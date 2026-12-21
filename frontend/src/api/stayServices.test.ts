import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'

import {
  addStayService,
  bookStayService,
  cancelStayService,
  getPartnerServices,
  getPartnerSlots,
  partnerCodeFromType,
  partnerTypeFromCode,
  rescheduleStayService,
} from './stayServices'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('US-13 / US-15 - Stay services API', () => {
  it('mapuje typ partnera na kod A lub B', () => {
    expect(partnerCodeFromType('MASSAGE_A')).toBe('A')
    expect(partnerCodeFromType('TRAINING_B')).toBe('B')
  })

  it('pobiera wolne terminy partnera dla usługi i dnia', async () => {
    const mock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({
        items: [{
          serviceId: 'A-MASSAGE-60',
          startsAt: '2026-12-22T10:00:00+01:00',
        }],
      })),
    )

    vi.stubGlobal('fetch', mock)

    const result = await getPartnerSlots('A', '2026-12-22', 'A-MASSAGE-60')

    expect(result.items).toHaveLength(1)
    expect(mock).toHaveBeenCalledWith(
      expect.stringContaining('/partners/A/slots?date=2026-12-22&serviceId=A-MASSAGE-60'),
      expect.objectContaining({
        method: 'GET',
        credentials: 'include',
        cache: 'no-store',
      }),
    )
  })

  it('wysyła POST rezerwacji usługi z exact scheduledAt', async () => {
    const mock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({
        id: 'svc-1',
        status: 'CONFIRMED',
        scheduledAt: '2026-12-22T10:00:00+01:00',
        rejectionReason: null,
      })),
    )

    vi.stubGlobal('fetch', mock)

    await bookStayService('res-1', 'svc-1', '2026-12-22T10:00:00+01:00')

    expect(mock).toHaveBeenCalledWith(
      expect.stringContaining('/reservations/res-1/services/svc-1/book'),
      expect.objectContaining({
        method: 'POST',
        credentials: 'include',
        body: JSON.stringify({ scheduledAt: '2026-12-22T10:00:00+01:00' }),
      }),
    )
  })

  it('zwraca REJECTED przy HTTP 200 bez rzucania wyjątku', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({
          id: 'svc-1',
          status: 'REJECTED',
          scheduledAt: null,
          rejectionReason: 'SLOT_TAKEN',
        }), { status: 200 }),
      ),
    )

    const result = await bookStayService('res-1', 'svc-1', '2026-12-22T10:00:00+01:00')
    expect(result.status).toBe('REJECTED')
    expect(result.rejectionReason).toBe('SLOT_TAKEN')
  })

  it.each([
    [409, 'SERVICE_OUTSIDE_STAY'],
    [409, 'SERVICE_TIME_CONFLICT'],
    [409, 'INVALID_STATE'],
    [401, 'UNAUTHORIZED'],
    [503, 'PARTNER_UNAVAILABLE'],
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
        bookStayService('res-1', 'svc-1', '2026-12-22T10:00:00+01:00'),
      ).rejects.toMatchObject({ status, code })
    },
  )
})

describe('US-14 - Extra service API', () => {
  it('mapuje kod partnera A/B na PartnerType', () => {
    expect(partnerTypeFromCode('A')).toBe('MASSAGE_A')
    expect(partnerTypeFromCode('B')).toBe('TRAINING_B')
  })

  it('pobiera aktualny katalog usług partnera', async () => {
    const mock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({
        items: [{
          id: 'B-FIT-45',
          name: 'Trening personalny',
          description: 'Trening 45 minut.',
          durationMinutes: 45,
          price: 150,
          currency: 'PLN',
          imageUrl: null,
        }],
      })),
    )
    vi.stubGlobal('fetch', mock)

    const result = await getPartnerServices('B')
    expect(result.items[0].name).toBe('Trening personalny')
    expect(mock).toHaveBeenCalledWith(
      expect.stringContaining('/partners/B/services'),
      expect.objectContaining({
        method: 'GET',
        credentials: 'include',
        cache: 'no-store',
      }),
    )
  })

  it('wysyła POST dodania usługi dodatkowej', async () => {
    const mock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({
        id: 'svc-new',
        partnerType: 'TRAINING_B',
        source: 'EXTRA',
        status: 'TO_ORDER',
      }), { status: 201 }),
    )
    vi.stubGlobal('fetch', mock)

    const created = await addStayService('res-1', 'TRAINING_B', 'B-FIT-45')
    expect(created.status).toBe('TO_ORDER')
    expect(mock).toHaveBeenCalledWith(
      expect.stringContaining('/reservations/res-1/services'),
      expect.objectContaining({
        method: 'POST',
        credentials: 'include',
        body: JSON.stringify({
          partnerType: 'TRAINING_B',
          partnerServiceId: 'B-FIT-45',
        }),
      }),
    )
  })
})

describe('US-16 - Cancel service API', () => {
  it('wysyła POST na endpoint anulowania pojedynczej usługi', async () => {
    const mock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({
        id: 'svc-1',
        status: 'CANCELLED',
      })),
    )
    vi.stubGlobal('fetch', mock)

    const result = await cancelStayService('res-1', 'svc-1')
    expect(result.status).toBe('CANCELLED')
    expect(mock).toHaveBeenCalledWith(
      expect.stringContaining('/reservations/res-1/services/svc-1/cancel'),
      expect.objectContaining({
        method: 'POST',
        credentials: 'include',
        cache: 'no-store',
      }),
    )
  })
})

describe('US-17 - Reschedule service API', () => {
  it('wysyła POST na endpoint bezpiecznego przeniesienia usługi', async () => {
    const mock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({
        id: 'svc-1',
        status: 'CONFIRMED',
        scheduledAt: '2026-12-23T11:00:00+01:00',
      })),
    )
    vi.stubGlobal('fetch', mock)

    const result = await rescheduleStayService('res-1', 'svc-1', '2026-12-23T11:00:00+01:00')
    expect(result.scheduledAt).toBe('2026-12-23T11:00:00+01:00')
    expect(mock).toHaveBeenCalledWith(
      expect.stringContaining('/reservations/res-1/services/svc-1/reschedule'),
      expect.objectContaining({
        method: 'POST',
        credentials: 'include',
        body: JSON.stringify({ scheduledAt: '2026-12-23T11:00:00+01:00' }),
      }),
    )
  })

  it.each([
    [409, 'SLOT_TAKEN'],
    [409, 'SERVICE_OUTSIDE_STAY'],
    [409, 'SERVICE_TIME_CONFLICT'],
    [503, 'PARTNER_UNAVAILABLE'],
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
        rescheduleStayService('res-1', 'svc-1', '2026-12-23T11:00:00+01:00'),
      ).rejects.toMatchObject({ status, code })
    },
  )
})
