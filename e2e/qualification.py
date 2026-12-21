"""Repeatable Playwright E2E qualification suite for Hotel C.

Uses only synthetic guest data and reads the local reception session secret
from environment variables (or local backend/.env) without printing or storing it.
"""

import base64
import hashlib
import hmac
import json
import os
import re
import time
import urllib.request
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from playwright.sync_api import sync_playwright

BASE_URL = os.environ.get("E2E_BASE_URL", "http://127.0.0.1:5173")
API_URL = os.environ.get("E2E_API_URL", "http://127.0.0.1:3000/api/v1")
MOCKS_URL = os.environ.get("E2E_MOCKS_URL", "http://127.0.0.1:4000")
CHROME_PATH = os.environ.get("E2E_CHROME_PATH") or None
SHOTS_DIR = os.environ.get("E2E_SHOTS_DIR") or None

if SHOTS_DIR:
    os.makedirs(SHOTS_DIR, exist_ok=True)


def read_env_value(path: str, key: str) -> str:
    if not os.path.exists(path):
        return ""
    with open(path, "r", encoding="utf-8") as handle:
        for line in handle:
            if "=" not in line:
                continue
            k, v = line.split("=", 1)
            if k.strip() == key:
                return v.strip().strip('"').strip("'")
    return ""


def make_session_jwt() -> str:
    secret = os.environ.get("E2E_SESSION_SECRET") or read_env_value(
        "backend/.env", "SESSION_SECRET"
    )
    if not secret:
        raise RuntimeError(
            "SESSION_SECRET missing. Run 'npm run setup' or set E2E_SESSION_SECRET."
        )

    def b64url(data: bytes) -> str:
        return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")

    header = b64url(json.dumps({"alg": "HS256", "typ": "JWT"}).encode())
    now = int(time.time())
    payload = b64url(
        json.dumps({"sub": "recepcja", "iat": now, "exp": now + 3600}).encode()
    )
    sig = b64url(
        hmac.new(secret.encode(), f"{header}.{payload}".encode(), hashlib.sha256).digest()
    )
    return f"{header}.{payload}.{sig}"


def set_partner_mode(partner: str, mode: str) -> None:
    req = urllib.request.Request(
        f"{MOCKS_URL}/control",
        data=json.dumps({"partner": partner, "mode": mode}).encode(),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req) as resp:
        assert resp.status == 200


def hotel_today() -> str:
    return datetime.now(ZoneInfo("Europe/Warsaw")).strftime("%Y-%m-%d")


def add_days(iso_date: str, days: int) -> str:
    d = datetime.strptime(iso_date, "%Y-%m-%d") + timedelta(days=days)
    return d.strftime("%Y-%m-%d")


def save_shot(page, filename: str) -> None:
    if SHOTS_DIR:
        page.screenshot(path=os.path.join(SHOTS_DIR, filename), full_page=True)


def check_horizontal_overflow(page, label: str) -> dict:
    overflow = page.evaluate(
        "() => document.documentElement.scrollWidth > document.documentElement.clientWidth"
    )
    sw = page.evaluate("() => document.documentElement.scrollWidth")
    cw = page.evaluate("() => document.documentElement.clientWidth")
    return {"label": label, "overflow": overflow, "scrollWidth": sw, "clientWidth": cw}


def main() -> None:
    results = []
    console_errors = []
    overflow_checks = []

    token = make_session_jwt()
    today = hotel_today()
    # Pick a far-future window to minimize collision with seeded/previous runs.
    offset = 300 + (int(time.time()) % 200)
    future_in = add_days(today, offset)
    future_out = add_days(future_in, 2)
    edited_note = f"E2E-US09-UPDATED-{int(time.time())}"

    launch_kwargs = {"headless": True}
    if CHROME_PATH and os.path.exists(CHROME_PATH):
        launch_kwargs["executable_path"] = CHROME_PATH

    with sync_playwright() as p:
        browser = p.chromium.launch(**launch_kwargs)
        try:
            # --- 1. GUEST PORTAL (DESKTOP + MOBILE) ---
            ctx = browser.new_context(viewport={"width": 1280, "height": 800})
            page = ctx.new_page()
            page.on(
                "console",
                lambda msg: console_errors.append(msg.text)
                if msg.type == "error"
                else None,
            )

            page.goto(BASE_URL, wait_until="networkidle")
            page.wait_for_selector("h1")
            overflow_checks.append(
                check_horizontal_overflow(page, "guest_portal_desktop")
            )
            save_shot(page, "01_guest_portal_desktop.png")

            page.keyboard.press("Tab")
            focused_tag = page.evaluate(
                "() => document.activeElement ? document.activeElement.tagName : 'NONE'"
            )
            results.append(
                ("UX: keyboard focus on Tab", focused_tag != "BODY", f"focused={focused_tag}")
            )

            # US-02 / US-04: room search
            page.locator("input[type='date']").nth(0).fill(future_in)
            page.locator("input[type='date']").nth(1).fill(future_out)
            page.get_by_role("button", name="Szukaj pokoi").click()
            page.get_by_role("button", name="Zarezerwuj").first.wait_for(timeout=10000)
            results.append(
                ("E2E: Guest room search (US-02/04)", True, f"{future_in}..{future_out}")
            )

            # US-05: guest booking & confirmation
            page.get_by_role("button", name="Zarezerwuj").first.click()
            page.get_by_label("Imię").fill("Test")
            page.get_by_label("Nazwisko").fill("Syntetyczny")
            page.get_by_label("E-mail").fill("guest.e2e@example.com")
            page.get_by_label("Telefon").fill("+48500000901")
            page.get_by_role("button", name="Potwierdź rezerwację").click()
            page.get_by_text("Rezerwacja potwierdzona").wait_for(timeout=10000)
            body_text = page.locator("body").inner_text()
            match = re.search(r"R-\d{6}", body_text)
            assert match, f"Reservation number missing in confirmation: {body_text[:400]}"
            guest_res_num = match.group(0)
            save_shot(page, "02_guest_booking_confirmed.png")
            results.append(
                ("E2E: Guest booking & confirmation (US-05)", True, guest_res_num)
            )

            # US-06: guest reservation lookup
            page.get_by_role("button", name="Sprawdź rezerwację").click()
            page.get_by_label("Numer rezerwacji").fill(guest_res_num)
            page.get_by_label("E-mail z rezerwacji").fill("guest.e2e@example.com")
            page.locator("form button[type='submit']").click()
            page.get_by_text(f"Rezerwacja {guest_res_num}").wait_for(timeout=10000)
            save_shot(page, "03_guest_lookup.png")
            results.append(
                ("E2E: Guest reservation lookup (US-06)", True, guest_res_num)
            )

            # Mobile viewport check on guest portal
            page.set_viewport_size({"width": 390, "height": 844})
            page.goto(BASE_URL, wait_until="networkidle")
            overflow_checks.append(
                check_horizontal_overflow(page, "guest_portal_mobile")
            )
            save_shot(page, "04_guest_portal_mobile.png")

            # US-27: reception login gate without session
            page.set_viewport_size({"width": 1280, "height": 800})
            page.get_by_role("button", name="Panel recepcji").click()
            page.get_by_text("Logowanie do recepcji").wait_for(timeout=10000)
            save_shot(page, "05_reception_login.png")
            results.append(
                ("E2E: Reception login gate without session (US-27)", True, "login form rendered")
            )
            ctx.close()

            # --- 2. RECEPTION AUTHENTICATED FLOWS ---
            rctx = browser.new_context(viewport={"width": 1280, "height": 800})
            rctx.add_cookies(
                [
                    {
                        "name": "hotel_session",
                        "value": token,
                        "domain": "127.0.0.1",
                        "path": "/",
                        "httpOnly": True,
                        "sameSite": "Lax",
                    }
                ]
            )
            rpage = rctx.new_page()
            rpage.on(
                "console",
                lambda msg: console_errors.append(msg.text)
                if msg.type == "error"
                else None,
            )

            rpage.goto(BASE_URL, wait_until="networkidle")
            rpage.get_by_role("button", name="Panel recepcji").click()
            rpage.get_by_text("Zalogowano jako: recepcja").wait_for(timeout=10000)
            overflow_checks.append(
                check_horizontal_overflow(rpage, "reception_dashboard_desktop")
            )
            save_shot(rpage, "06_reception_dashboard.png")
            results.append(
                ("E2E: Reception session refresh (US-27)", True, "authenticated")
            )

            # US-01: rooms registry
            rpage.get_by_role("button", name="Pokoje").click()
            rpage.get_by_text("Ewidencja pokoi").wait_for(timeout=10000)
            rpage.wait_for_selector("table, .rooms-list, ul", timeout=10000)
            save_shot(rpage, "07_reception_rooms.png")
            results.append(("E2E: Rooms registry (US-01)", True, "rendered"))

            # US-11 / US-12: reservations list & details
            rpage.get_by_role("button", name="Rezerwacje").click()
            rpage.get_by_placeholder("R-000001 lub Kowalski").fill(guest_res_num)
            rpage.locator("form[aria-label='Filtry rezerwacji'] button[type='submit']").click()
            rpage.get_by_text(guest_res_num).first.wait_for(timeout=10000)
            save_shot(rpage, "08_reception_reservations.png")
            results.append(
                ("E2E: Reservations list & search (US-11)", True, guest_res_num)
            )

            rpage.locator("table button").first.click()
            rpage.get_by_text(f"Rezerwacja {guest_res_num}").wait_for(timeout=10000)
            results.append(
                ("E2E: Reservation details & stay plan (US-12)", True, guest_res_num)
            )

            # US-09: edit reservation, save, re-read from API, confirm change in UI
            rpage.get_by_role("button", name="Edytuj rezerwację").click()
            rpage.get_by_label("Uwagi").fill(edited_note)
            rpage.get_by_role("button", name="Zapisz zmiany").click()
            rpage.get_by_text("Zmiany zapisane.").wait_for(timeout=10000)
            rpage.get_by_role("button", name="Odśwież szczegóły").click()
            rpage.get_by_text(f"Rezerwacja {guest_res_num}").wait_for(timeout=10000)
            rpage.get_by_text(edited_note).wait_for(timeout=10000)
            save_shot(rpage, "09a_reception_reservation_edited.png")
            results.append(
                ("E2E: Edit reservation + API reload (US-09)", True, edited_note)
            )

            # US-14: add extra service
            rpage.get_by_role("button", name="Dodaj usługę dodatkową").click()
            rpage.locator("input[name='extra-service-item']").first.wait_for(timeout=10000)
            rpage.locator("input[name='extra-service-item']").first.check()
            rpage.get_by_role("button", name="Dodaj usługę").click()
            rpage.get_by_text(
                "Usługa dodatkowa została dodana do planu pobytu."
            ).wait_for(timeout=10000)
            results.append(
                ("E2E: Add extra service (US-14)", True, "EXTRA / TO_ORDER added")
            )

            # US-13: book partner service
            rpage.get_by_role("button", name="Zarezerwuj termin").first.click()
            rpage.locator("input[type='radio']").first.wait_for(timeout=10000)
            rpage.locator("input[type='radio']").first.check()
            rpage.get_by_role("button", name="Zarezerwuj termin").click()
            rpage.get_by_text("Termin usługi został zarezerwowany.").wait_for(timeout=10000)
            results.append(("E2E: Book partner service (US-13)", True, "CONFIRMED"))

            # US-17: reschedule partner service
            rpage.get_by_role("button", name="Przenieś termin").first.click()
            rpage.locator("input[type='radio']").nth(1).wait_for(timeout=10000)
            rpage.locator("input[type='radio']").nth(1).check()
            rpage.get_by_role("button", name="Potwierdź przeniesienie").click()
            rpage.get_by_text("Termin usługi został przeniesiony.").wait_for(timeout=10000)
            results.append(
                ("E2E: Reschedule partner service (US-17)", True, "moved to slot 2")
            )
            save_shot(rpage, "09_reception_details_with_service.png")

            # US-16: cancel service with partner A down -> CANCEL_RETRY
            set_partner_mode("a", "error")
            rpage.get_by_role("button", name="Anuluj usługę").first.click()
            rpage.get_by_role("button", name="Potwierdź anulowanie usługi").click()
            rpage.get_by_text(
                "Nie udało się potwierdzić anulowania u partnera. Usługa oczekuje na ponowienie anulowania."
            ).wait_for(timeout=10000)
            results.append(
                ("E2E: Cancel service with partner down -> CANCEL_RETRY (US-16)", True, "CANCEL_RETRY")
            )

            # US-10: cancel reservation
            rpage.get_by_role("button", name="Anuluj rezerwację").click()
            rpage.get_by_role("button", name="Potwierdź anulowanie").click()
            rpage.get_by_text("Rezerwacja została anulowana.").wait_for(timeout=10000)
            results.append(("E2E: Cancel reservation (US-10)", True, guest_res_num))

            # US-20: retry tasks list & manual execution
            rpage.get_by_role("button", name="Do ponowienia").click()
            rpage.get_by_text(f"Anulowanie usługi — {guest_res_num}").wait_for(timeout=10000)
            overflow_checks.append(
                check_horizontal_overflow(rpage, "reception_retry_tasks_desktop")
            )
            save_shot(rpage, "10_reception_retry_tasks.png")

            set_partner_mode("a", "ok")
            task_card = rpage.locator(".retry-task-card", has_text=guest_res_num).first
            task_card.get_by_role("button", name="Ponów operację").click()
            rpage.get_by_text(
                f"Operacja dla rezerwacji {guest_res_num} została zakończona."
            ).wait_for(timeout=10000)
            results.append(
                ("E2E: Retry task manual execution (US-20)", True, guest_res_num)
            )

            # US-08, US-18, US-19: reception booking, check-in, check-out
            with urllib.request.urlopen(
                f"{API_URL}/availability?checkIn={today}&checkOut={add_days(today, 1)}&guests=1"
            ) as resp:
                avail_today = json.loads(resp.read().decode())
            if avail_today.get("items"):
                free_type = avail_today["items"][0]["name"]
                rpage.get_by_role("button", name="Nowa rezerwacja").click()
                rpage.locator("input[type='date']").nth(0).fill(today)
                rpage.locator("input[type='date']").nth(1).fill(add_days(today, 1))
                rpage.get_by_label("Typ pokoju").select_option(label=free_type)
                rpage.get_by_label("Imię").fill("Test")
                rpage.get_by_label("Nazwisko").fill("CheckInOut")
                rpage.get_by_label("E-mail").fill("checkin.e2e@example.com")
                rpage.get_by_label("Telefon").fill("+48500000902")
                rpage.locator(
                    "form[aria-label='Nowa rezerwacja recepcji'] button[type='submit']"
                ).click()
                rpage.get_by_text("Rezerwacja utworzona").wait_for(timeout=10000)
                ci_num = rpage.locator(".reservation-number").inner_text().strip()
                assert ci_num.startswith("R-"), f"Invalid reservation number: {ci_num}"
                results.append(
                    ("E2E: Reception booking (US-08)", True, f"{ci_num} ({free_type})")
                )

                rpage.get_by_role("button", name="Rezerwacje").click()
                rpage.get_by_placeholder("R-000001 lub Kowalski").fill(ci_num)
                rpage.locator(
                    "form[aria-label='Filtry rezerwacji'] button[type='submit']"
                ).click()
                rpage.get_by_text(ci_num).first.wait_for(timeout=10000)
                rpage.locator("table button").first.click()
                rpage.get_by_text(f"Rezerwacja {ci_num}").wait_for(timeout=10000)

                rpage.get_by_role("button", name="Zamelduj gościa").click()
                rpage.get_by_role("button", name="Potwierdź zameldowanie").click()
                rpage.get_by_text("Gość został zameldowany.").wait_for(timeout=10000)
                results.append(("E2E: Guest check-in (US-18)", True, ci_num))

                rpage.get_by_role("button", name="Wymelduj gościa").click()
                rpage.get_by_role("button", name="Potwierdź wymeldowanie").click()
                rpage.get_by_text("Gość został wymeldowany.").wait_for(timeout=10000)
                results.append(("E2E: Guest check-out (US-19)", True, ci_num))
                rpage.get_by_role("button", name="Wróć do listy rezerwacji").click()
            else:
                results.append(
                    ("E2E: Reception booking/check-in/check-out (US-08/18/19)", False, "No room available for today")
                )

            # Mobile viewport check on reception list
            rpage.set_viewport_size({"width": 390, "height": 844})
            overflow_checks.append(
                check_horizontal_overflow(rpage, "reception_reservations_mobile")
            )
            save_shot(rpage, "11_reception_mobile.png")

            # Logout
            rpage.get_by_role("button", name="Wyloguj się").click()
            rpage.get_by_text("Wylogowano pomyślnie.").wait_for(timeout=10000)
            results.append(("E2E: Reception logout (US-27)", True, "cookie cleared"))
            rctx.close()
        finally:
            set_partner_mode("a", "ok")
            set_partner_mode("b", "ok")
            set_partner_mode("d", "ok")
            browser.close()

    print("=== E2E RESULTS ===")
    for name, ok, detail in results:
        print(f"{'PASS' if ok else 'FAIL'} | {name} | {detail}")
    print("=== OVERFLOW CHECKS ===")
    for oc in overflow_checks:
        print(json.dumps(oc))
    print(f"=== CONSOLE ERRORS ({len(console_errors)}) ===")
    for err in console_errors[:10]:
        print(" -", err)

    if not all(ok for _, ok, _ in results):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
