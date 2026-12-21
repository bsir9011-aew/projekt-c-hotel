import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import {
  getReceptionSession,
  loginReception,
  logoutReception,
  type ReceptionSession,
} from '../../api/auth'
import { ApiError } from '../../api/client'
import RoomsRegistry from './RoomsRegistry'
import ReservationsList from './ReservationsList'
import ReceptionBooking from './ReceptionBooking'
import RetryTasksList from './RetryTasksList'

type SessionState =
  | { kind: 'checking' }
  | { kind: 'anonymous' }
  | { kind: 'authenticated'; session: ReceptionSession }
  | { kind: 'error' }

type Props = {
  onBack: () => void
}

export default function ReceptionPanel({ onBack }: Props) {
  const [state, setState] = useState<SessionState>({
    kind: 'checking',
  })

  const [login, setLogin] = useState('')
  const [password, setPassword] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [retry, setRetry] = useState(0)
  const [operationBusy, setOperationBusy] = useState(false)

  const [view, setView] = useState<
    'home' | 'rooms' | 'reservations' | 'create' | 'retry-tasks'
  >('home')

  const handleSessionExpired = useCallback(() => {
    setOperationBusy(false)
    setView('home')
    setPassword('')
    setState({ kind: 'anonymous' })
    setMessage('Sesja recepcji wygasła. Zaloguj się ponownie.')
  }, [])

  useEffect(() => {
    const controller = new AbortController()

    getReceptionSession(controller.signal)
      .then(session => {
        if (!controller.signal.aborted) {
          setState({ kind: 'authenticated', session })
        }
      })
      .catch(error => {
        if (controller.signal.aborted) return

        if (
          error instanceof ApiError &&
          error.status === 401
        ) {
          setState({ kind: 'anonymous' })
        } else {
          setState({ kind: 'error' })
        }
      })

    return () => controller.abort()
  }, [retry])

  function checkSession() {
    setMessage('')
    setPassword('')
    setState({ kind: 'checking' })
    setRetry(previous => previous + 1)
  }

  async function handleLogin(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault()

    if (busy) return

    setMessage('')

    const normalizedLogin = login.trim()

    if (
      !normalizedLogin ||
      !password ||
      normalizedLogin.length > 100 ||
      password.length > 200
    ) {
      setMessage('Podaj poprawny login i hasło.')
      return
    }

    setBusy(true)

    let loginAccepted = false

    try {
      await loginReception({
        login: normalizedLogin,
        password,
      })

      loginAccepted = true

      // Weryfikacja, czy przeglądarka rzeczywiście
      // otrzymała i zachowała ciasteczko sesyjne.
      const session = await getReceptionSession()

      setState({
        kind: 'authenticated',
        session,
      })
    } catch (error) {
      if (
        error instanceof ApiError &&
        error.status === 401
      ) {
        setMessage(
          loginAccepted
            ? 'Nie udało się utrzymać sesji. Sprawdź ustawienia ciasteczek.'
            : 'Nieprawidłowy login lub hasło.',
        )
      } else if (
        error instanceof ApiError &&
        error.status === 429
      ) {
        setMessage(
          'Zbyt wiele prób logowania. Odczekaj minutę.',
        )
      } else {
        setMessage(
          'Nie udało się potwierdzić logowania. Sprawdź sesję lub spróbuj ponownie.',
        )
      }
    } finally {
      setPassword('')
      setBusy(false)
    }
  }

  async function handleLogout() {
    if (busy || operationBusy) return

    setBusy(true)
    setMessage('')

    try {
      await logoutReception()
      setView('home')

      setLogin('')
      setPassword('')
      setState({ kind: 'anonymous' })
      setMessage('Wylogowano pomyślnie.')
    } catch {
      setMessage(
        'Nie udało się potwierdzić wylogowania. Spróbuj ponownie.',
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="reception-panel">
      <h1>Hotel C</h1>
      <h2>Panel recepcji</h2>

      <button
        type="button"
        className="secondary-button reception-back"
        disabled={busy || operationBusy}
        onClick={onBack}
      >
        Wróć do portalu gościa
      </button>

      {state.kind === 'checking' && (
        <p role="status">Sprawdzanie sesji...</p>
      )}

      {state.kind === 'error' && (
        <section>
          <p role="alert" className="error-message">
            Nie udało się sprawdzić sesji recepcji.
          </p>

          <button
            type="button"
            onClick={checkSession}
          >
            Sprawdź sesję ponownie
          </button>
        </section>
      )}

      {state.kind === 'anonymous' && (
        <section className="reception-login">
          <h3>Logowanie do recepcji</h3>

          <form
            aria-label="Logowanie recepcji"
            aria-busy={busy}
            noValidate
            onSubmit={handleLogin}
          >
            <label>
              Login
              <input
                autoComplete="username"
                maxLength={100}
                value={login}
                disabled={busy || operationBusy}
                onChange={event => {
                  setLogin(event.target.value)
                  setMessage('')
                }}
              />
            </label>

            <label>
              Hasło
              <input
                type="password"
                autoComplete="current-password"
                maxLength={200}
                value={password}
                disabled={busy || operationBusy}
                onChange={event => {
                  setPassword(event.target.value)
                  setMessage('')
                }}
              />
            </label>

            <div className="booking-actions">
              <button
                type="submit"
                disabled={busy || operationBusy}
              >
                {busy ? 'Logowanie...' : 'Zaloguj się'}
              </button>

              <button
                type="button"
                className="secondary-button"
                disabled={busy || operationBusy}
                onClick={checkSession}
              >
                Sprawdź sesję
              </button>
            </div>
          </form>
        </section>
      )}

      {state.kind === 'authenticated' && (
        <section className="reception-dashboard">
          <h3>Panel pracownika hotelu</h3>

          <p className="success-message" role="status">
            Zalogowano jako: {state.session.login}
          </p>

          <div className="booking-actions">
            <button
              type="button"
              disabled={busy || operationBusy}
              aria-pressed={view === 'rooms'}
              onClick={() => setView('rooms')}
            >
              Pokoje
            </button>

            <button
              type="button"
              disabled={busy || operationBusy}
              aria-pressed={view === 'reservations'}
              onClick={() => setView('reservations')}
            >
              Rezerwacje
            </button>

            <button
              type="button"
              disabled={busy || operationBusy}
              aria-pressed={view === 'create'}
              onClick={() => setView('create')}
            >
              Nowa rezerwacja
            </button>

            <button
              type="button"
              disabled={busy || operationBusy}
              aria-pressed={view === 'retry-tasks'}
              onClick={() => setView('retry-tasks')}
            >
              Do ponowienia
            </button>

            {view !== 'home' && (
              <button
                type="button"
                className="secondary-button"
                disabled={busy || operationBusy}
                onClick={() => setView('home')}
              >
                Wróć do panelu
              </button>
            )}

            <button
              type="button"
              disabled={busy || operationBusy}
              onClick={() => void handleLogout()}
            >
              {busy ? 'Wylogowywanie...' : 'Wyloguj się'}
            </button>
          </div>

          {view === 'rooms' && !busy && (
            <RoomsRegistry
              onSessionExpired={handleSessionExpired}
            />
          )}

          {view === 'reservations' && !busy && (
            <ReservationsList
              onSessionExpired={handleSessionExpired}
              onBusyChange={setOperationBusy}
            />
          )}

          {view === 'create' && !busy && (
            <ReceptionBooking
              onSessionExpired={handleSessionExpired}
              onBusyChange={setOperationBusy}
              onViewReservations={() => setView('reservations')}
            />
          )}

          {view === 'retry-tasks' && !busy && (
            <RetryTasksList
              onSessionExpired={handleSessionExpired}
              onBusyChange={setOperationBusy}
            />
          )}
        </section>
      )}

      {message && (
        <p
          role={
            message === 'Wylogowano pomyślnie.'
              ? 'status'
              : 'alert'
          }
          className={
            message === 'Wylogowano pomyślnie.'
              ? 'success-message'
              : 'error-message'
          }
        >
          {message}
        </p>
      )}
    </main>
  )
}
