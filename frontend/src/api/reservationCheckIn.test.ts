import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'

import { checkInReceptionReservation } from './receptionReservations'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('US-18 - Check-in API', () => {
  it('wysyła POST na endpoint zameldowania z conditional=false domyślnie', async () => {
    const mock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({
        status: 'CHECKED_IN',
        voucherStatus: 'NONE',
        services: [],
      })),
    )

    vi.stubGlobal('fetch', mock)

    await checkInReceptionReservation('id-1')

    expect(mock).toHaveBeenCalledWith(
      expect.stringContaining('/reservations/id-1/check-in'),
      expect.objectContaining({
        credentials: 'include',
        method: 'POST',
        body: JSON.stringify({ conditional: false }),
      }),
    )
  })

  it('wysyła conditional=true dla świadomego zameldowania warunkowego', async () => {
    const mock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({
        status: 'CHECKED_IN',
        voucherStatus: 'PENDING_VERIFICATION',
        services: [],
      })),
    )

    vi.stubGlobal('fetch', mock)

    await checkInReceptionReservation('id-1', { conditional: true })

    expect(mock).toHaveBeenCalledWith(
      expect.stringContaining('/reservations/id-1/check-in'),
      expect.objectContaining({
        credentials: 'include',
        method: 'POST',
        body: JSON.stringify({ conditional: true }),
      }),
    )
  })

  it.each([
    [409, 'CHECK_IN_NOT_ALLOWED'],
    [422, 'VOUCHER_INVALID'],
    [503, 'PARTNER_UNAVAILABLE'],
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
        checkInReceptionReservation('id-1'),
      ).rejects.toMatchObject({ status, code })
    },
  )
})
