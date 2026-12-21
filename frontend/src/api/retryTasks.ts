import { apiRequest } from './client'

export type RetryTaskType =
  | 'CANCEL_SERVICE'
  | 'VERIFY_VOUCHER'
  | 'SETTLE_VOUCHER'

export type RetryTaskPartner = 'A' | 'B' | 'D'

export type RetryTask = {
  id: string
  type: RetryTaskType
  partner: RetryTaskPartner
  reservationId: string
  reservationNumber: string
  description: string
  status: string
}

export type RetryTasksResponse = {
  items: RetryTask[]
}

export type RetryResult = {
  id: string
  done: boolean
  status: string
}

export function getRetryTasks(
  signal?: AbortSignal,
): Promise<RetryTasksResponse> {
  return apiRequest<RetryTasksResponse>('/retry-tasks', {
    method: 'GET',
    credentials: 'include',
    cache: 'no-store',
    signal,
  })
}

export function retryTask(id: string): Promise<RetryResult> {
  return apiRequest<RetryResult>(
    `/retry-tasks/${encodeURIComponent(id)}/retry`,
    {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
    },
  )
}
