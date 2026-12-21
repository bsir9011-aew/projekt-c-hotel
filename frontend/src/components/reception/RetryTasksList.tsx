import { useEffect, useRef, useState } from 'react'
import { ApiError } from '../../api/client'
import {
  getRetryTasks,
  retryTask,
  type RetryTask,
  type RetryTaskPartner,
} from '../../api/retryTasks'
import {
  serviceStatusLabels,
  voucherStatusLabels,
} from '../../utils/reservationLabels'

type Props = {
  onSessionExpired: () => void
  onBusyChange?: (busy: boolean) => void
}

type ListState =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'ready'; items: RetryTask[] }

const partnerLabelsByCode: Record<RetryTaskPartner, string> = {
  A: 'Masaże (Partner A)',
  B: 'Fitness (Partner B)',
  D: 'Vouchery (Partner D)',
}

const statusLabels: Record<string, string> = {
  ...serviceStatusLabels,
  ...voucherStatusLabels,
}

function taskTypeLabel(task: RetryTask): string {
  if (task.type === 'CANCEL_SERVICE') {
    return task.id.startsWith('moved:')
      ? 'Anulowanie starego terminu po przeniesieniu'
      : 'Anulowanie usługi'
  }
  if (task.type === 'VERIFY_VOUCHER') {
    return 'Weryfikacja vouchera'
  }
  return 'Rozliczenie vouchera'
}

export default function RetryTasksList({
  onSessionExpired,
  onBusyChange,
}: Props) {
  const [state, setState] = useState<ListState>({ kind: 'loading' })
  const [reloadCount, setReloadCount] = useState(0)
  const [retryingId, setRetryingId] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<{
    kind: 'success' | 'warning' | 'error'
    text: string
  } | null>(null)
  const submitting = useRef(false)

  useEffect(() => {
    const controller = new AbortController()
    let active = true

    getRetryTasks(controller.signal)
      .then(response => {
        if (!active || controller.signal.aborted) return
        setState({ kind: 'ready', items: response.items })
      })
      .catch(error => {
        if (!active || controller.signal.aborted) return

        if (error instanceof ApiError && error.status === 401) {
          onSessionExpired()
          return
        }

        setState({ kind: 'error' })
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [reloadCount, onSessionExpired])

  function reloadList(keepFeedback = false) {
    if (!keepFeedback) {
      setFeedback(null)
    }
    setState({ kind: 'loading' })
    setReloadCount(prev => prev + 1)
  }

  async function handleRetry(task: RetryTask) {
    if (submitting.current) return

    submitting.current = true
    setRetryingId(task.id)
    setFeedback(null)
    onBusyChange?.(true)

    try {
      const result = await retryTask(task.id)

      if (result.done) {
        setFeedback({
          kind: 'success',
          text: `Operacja dla rezerwacji ${task.reservationNumber} została zakończona.`,
        })
      } else {
        setFeedback({
          kind: 'warning',
          text: `Partner nadal nie odpowiada. Operacja dla rezerwacji ${task.reservationNumber} pozostaje na liście.`,
        })
      }

      reloadList(true)
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        onSessionExpired()
        return
      }

      if (error instanceof ApiError && error.status === 404) {
        setFeedback({
          kind: 'success',
          text: `Operacja dla rezerwacji ${task.reservationNumber} została już wcześniej zakończona.`,
        })
        reloadList(true)
        return
      }

      setFeedback({
        kind: 'error',
        text: 'Nie udało się potwierdzić wyniku ponowienia. Odśwież listę i sprawdź aktualny stan.',
      })
    } finally {
      submitting.current = false
      setRetryingId(null)
      onBusyChange?.(false)
    }
  }

  return (
    <section
      className="retry-tasks"
      aria-label="Operacje do ponowienia"
    >
      <h3>Operacje do ponowienia</h3>

      <button
        type="button"
        className="secondary-button"
        disabled={retryingId !== null}
        onClick={() => reloadList(false)}
      >
        Odśwież listę
      </button>

      {feedback && (
        <p
          role={feedback.kind === 'error' ? 'alert' : 'status'}
          className={
            feedback.kind === 'success'
              ? 'success-message'
              : feedback.kind === 'warning'
                ? 'partner-warning'
                : 'error-message'
          }
        >
          {feedback.text}
        </p>
      )}

      {state.kind === 'loading' && (
        <p role="status">Pobieranie operacji do ponowienia...</p>
      )}

      {state.kind === 'error' && (
        <p role="alert" className="error-message">
          Nie udało się pobrać listy operacji do ponowienia.
        </p>
      )}

      {state.kind === 'ready' && state.items.length === 0 && (
        <p role="status">Brak operacji oczekujących na ponowienie.</p>
      )}

      {state.kind === 'ready' && state.items.length > 0 && (
        <ul className="retry-tasks-list">
          {state.items.map(task => {
            const isRetrying = retryingId === task.id
            return (
              <li key={task.id} className="retry-task-card">
                <h4>
                  {taskTypeLabel(task)} — {task.reservationNumber}
                </h4>

                <dl>
                  <dt>Partner</dt>
                  <dd>{partnerLabelsByCode[task.partner]}</dd>

                  <dt>Numer rezerwacji</dt>
                  <dd>{task.reservationNumber}</dd>

                  <dt>Opis</dt>
                  <dd>{task.description}</dd>

                  <dt>Status</dt>
                  <dd>{statusLabels[task.status] ?? task.status}</dd>
                </dl>

                <button
                  type="button"
                  disabled={retryingId !== null}
                  onClick={() => void handleRetry(task)}
                >
                  {isRetrying ? 'Ponawianie...' : 'Ponów operację'}
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
