import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'

import { checkOutReceptionReservation } from './receptionReservations'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('US-19 - Check-out API', () => {
  it('wysyła POST na endpoint wymeldowania', async () => {
    const mock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({
        status: 'COMPLETED',
        voucherStatus: 'NONE',
        services: [],
      })),
    )

    vi.stubGlobal('fetch', mock)

    await checkOutReceptionReservation('id-1')

    expect(mock).toHaveBeenCalledWith(
      expect.stringContaining('/reservations/id-1/check-out'),
      expect.objectContaining({
        credentials: 'include',
        method: 'POST',
      }),
    )
  })

  it.each([
    [409, 'INVALID_STATE'],
    [401, 'UNAUTHORIZED'],
  ])(
    'zachowuje błąd %i %s',
    async (status, code) => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          new Response(JSON.stringify({ code }), { status }),
        ),
      )

      await expect(
        checkOutReceptionReservation('id-1'),
      ).rejects.toMatchObject({ status, code })
    },
  )
})
