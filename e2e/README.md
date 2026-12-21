# Testy E2E (Playwright)

Skrypt [qualification.py](qualification.py) uruchamia pełny scenariusz E2E w rzeczywistej przeglądarce Chromium / Google Chrome na uruchomionym lokalnym środowisku Hotel C.

## Wymagania

- Uruchomione lokalne środowisko (`npm run setup`, a następnie `npm start`):
  - frontend: `http://127.0.0.1:5173`
  - backend API: `http://127.0.0.1:3000/api/v1`
  - symulatory partnerów: `http://127.0.0.1:4000`
- Python 3 oraz pakiet `playwright` (`pip install playwright`).
- Przeglądarka Chromium/Chrome (zainstalowana przez `playwright install chromium` albo podana przez `E2E_CHROME_PATH`).

## Uruchomienie

Z katalogu głównego repozytorium:

```bash
python3 e2e/qualification.py
```

Opcjonalne zmienne środowiskowe:

| Zmienna | Domyślna wartość | Opis |
|---------|------------------|------|
| `E2E_BASE_URL` | `http://127.0.0.1:5173` | Adres frontendu |
| `E2E_API_URL` | `http://127.0.0.1:3000/api/v1` | Adres API backendu |
| `E2E_MOCKS_URL` | `http://127.0.0.1:4000` | Adres symulatorów partnerów |
| `E2E_CHROME_PATH` | *(domyślny Chromium Playwright)* | Ścieżka do binarnego pliku Chrome/Chromium |
| `E2E_SHOTS_DIR` | *(brak zapisu zrzutów)* | Katalog wyjściowy dla zrzutów ekranu PNG |
| `E2E_SESSION_SECRET` | *(odczyt z `backend/.env`)* | Lokalny sekret sesji do podpisania ciasteczka testowego |

## Bezpieczeństwo i dane testowe

- Skrypt **nie zapisuje** ani nie wypisuje żadnych sekretów, haseł ani tokenów.
- Wykorzystuje wyłącznie **syntetyczne dane gości** (`@example.com`, fikcyjne numery telefonów).
- Po zakończeniu (również w przypadku błędu) przywraca tryby wszystkich symulatorów partnerów (`a`, `b`, `d`) do `ok`.
