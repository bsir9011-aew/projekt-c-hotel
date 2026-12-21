import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'

import { getRetryTasks, retryTask } from './retryTasks'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('US-20 - Retry tasks API', () => {
  it('pobiera listę operacji do ponowienia z credentials include', async () => {
    const mock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({
        items: [{
          id: 'service:123',
          type: 'CANCEL_SERVICE',
          partner: 'A',
          reservationId: 'res-1',
          reservationNumber: 'R-000020',
          description: 'Masaż relaksacyjny',
          status: 'CANCEL_RETRY',
        }],
      })),
    )
    vi.stubGlobal('fetch', mock)

    const result = await getRetryTasks()
    expect(result.items).toHaveLength(1)
    expect(mock).toHaveBeenCalledWith(
      expect.stringContaining('/retry-tasks'),
      expect.objectContaining({
        method: 'GET',
        credentials: 'include',
        cache: 'no-store',
      }),
    )
  })

  it('wysyła POST na endpoint ponowienia z zakodowanym ID', async () => {
    const mock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({
        id: 'moved:123',
        done: true,
        status: 'CANCELLED',
      })),
    )
    vi.stubGlobal('fetch', mock)

    const result = await retryTask('moved:123')
    expect(result.done).toBe(true)
    expect(mock).toHaveBeenCalledWith(
      expect.stringContaining('/retry-tasks/moved%3A123/retry'),
      expect.objectContaining({
        method: 'POST',
        credentials: 'include',
        cache: 'no-store',
      }),
    )
  })

  it('zachowuje błąd 404 dla już zakończonej operacji', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ code: 'NOT_FOUND' }), { status: 404 }),
      ),
    )

    await expect(retryTask('service:done')).rejects.toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    })
  })
})
