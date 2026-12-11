import { describe, it, expect, beforeEach, vi } from 'vitest'
import { initialMyTables, openTables } from '../data/tables'

const STORAGE_KEY = 'bga:myTables:v2'
import {
  acceptTable,
  CONFIRM_MS,
  emptyReason,
  filterTables,
  getGameTables,
  getMyTables,
  FILL_AFTER_MS,
  getOpenTables,
  joinTable,
  TABLES_PAGE_SIZE,
} from '../tables'

describe('開放桌（TABLE）', () => {
  it('sorts by newest first by default', () => {
    const result = filterTables(openTables)
    expect(result[0].createdAt >= result[1].createdAt).toBe(true)
  })

  it('filters by game name and pace', () => {
    const result = filterTables(openTables, { query: '狼人', pace: ['turn'] })
    expect(result.length).toBeGreaterThan(0)
    expect(result.every((table) => table.gameSlug === 'werewolves' && table.pace === 'turn')).toBe(
      true,
    )
  })

  it('puts tables without an estimated wait last when sorting by wait', () => {
    const result = filterTables(openTables, { sort: 'wait' })
    expect(result.at(-1).estimatedWaitMinutes).toBeNull()
  })

  it('only gives 你的回合 to turn-based tables (MYTBL-04)', async () => {
    for (const mine of initialMyTables.filter((item) => item.isMyTurn)) {
      expect(openTables.find((table) => table.id === mine.tableId).pace).toBe('turn')
    }
  })
})

describe('遊戲主畫面的開放桌（PRD 7.4 第 4 條）', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.useFakeTimers()
  })

  async function load(slug) {
    const promise = getGameTables(slug)
    await vi.runAllTimersAsync()
    return promise
  }

  it('shows the newest 3 tables of this game and how many there are', async () => {
    const { tables, total } = await load('werewolves')
    expect(total).toBe(4)
    expect(tables).toHaveLength(3)
    expect(tables.every((table) => table.gameSlug === 'werewolves')).toBe(true)
    expect(tables[0].createdAt >= tables[1].createdAt).toBe(true)
  })

  it('leaves out tables I already joined', async () => {
    // 回合制：一開始就有一桌即時制在對戰，即時制的桌加不進去（MYTBL-12）
    const first = (await load('werewolves')).tables.find((table) => table.pace === 'turn')
    const joining = joinTable(first.id)
    await vi.runAllTimersAsync()
    await joining
    const { tables, total } = await load('werewolves')
    expect(total).toBe(3)
    expect(tables.map((table) => table.id)).not.toContain(first.id)
  })

  it('is empty for a game nobody has opened a table for', async () => {
    expect(await load('twilight-imperium')).toEqual({ total: 0, tables: [] })
  })
})

describe('尋找開放桌（PRD 7.5）', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.useFakeTimers()
  })

  async function run(promise) {
    await vi.runAllTimersAsync()
    return promise
  }

  it('leaves out tables I already joined, like the game page does', async () => {
    const all = await run(getOpenTables({}))
    const target = all.tables.find((table) => table.status === 'waiting' && table.pace === 'turn')
    await run(joinTable(target.id))
    const after = await run(getOpenTables({}))
    expect(after.tables.map((table) => table.id)).not.toContain(target.id)
    expect(after.total).toBe(all.total - 1)
  })

  it('filters by mode and pace together', async () => {
    const { tables } = await run(getOpenTables({ mode: ['arena'], pace: ['turn'] }))
    expect(tables.length).toBeGreaterThan(0)
    expect(tables.every((table) => table.mode === 'arena' && table.pace === 'turn')).toBe(true)
  })

  it('hands out tables in batches of 20 with the total (載入更多)', async () => {
    const first = await run(getOpenTables({}))
    expect(first.tables).toHaveLength(TABLES_PAGE_SIZE)
    // 40 桌扣掉一開始就在我的牌桌裡的 7 桌
    expect(first.total).toBe(33)
    const next = await run(getOpenTables({}, { offset: TABLES_PAGE_SIZE }))
    expect(next.tables).toHaveLength(13)
    const ids = [...first.tables, ...next.tables].map((table) => table.id)
    expect(new Set(ids).size).toBe(33)
  })
})

describe('尋找開放桌沒有結果時是哪一種（#40）', () => {
  beforeEach(() => localStorage.clear())

  it('says no-game when the keyword matches no game (TABLE-12)', () => {
    expect(emptyReason({ query: 'xyz' })).toBe('no-game')
  })

  it('says no-tables when the game exists but nobody opened a table (TABLE-11)', () => {
    expect(emptyReason({ query: 'Twilight Imperium' })).toBe('no-tables')
  })

  it('says filtered when there are tables but the mode or pace filtered them out', () => {
    expect(emptyReason({ query: '狼人' })).toBe('filtered')
  })
})

// 放最後：自動刷新會改到模組裡的開放桌，前面的測試才不受影響
describe('自動刷新像真的網站一樣（TABLE-06）', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.useFakeTimers()
  })

  it('keeps opening new tables, so the list never runs dry', async () => {
    const counts = []
    for (let i = 0; i < 30; i += 1) {
      const promise = getOpenTables({}, { refresh: true })
      await vi.runAllTimersAsync()
      counts.push((await promise).total)
    }
    // 全站 34～46 桌；列表不放自己已經加入的
    expect(Math.min(...counts)).toBeGreaterThanOrEqual(34 - initialMyTables.length)
    expect(Math.max(...counts)).toBeLessThanOrEqual(46)
    expect(new Set(counts).size).toBeGreaterThan(1)
  })
})

describe('我的牌桌（MYTBL）', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.useFakeTimers()
  })

  it('puts tables that need you first: your turn, then realtime, then the rest', async () => {
    const promise = getMyTables()
    await vi.runAllTimersAsync()
    const { playing, queued } = await promise
    const kinds = playing.map((row) =>
      row.isMyTurn ? 'turn' : row.table.pace === 'realtime' ? 'live' : 'other',
    )
    expect(kinds).toEqual(['turn', 'turn', 'live', 'other', 'other'])
    expect(queued.every((row) => row.status === 'queued')).toBe(true)
  })

  const run = async (promise) => {
    await vi.runAllTimersAsync()
    return promise
  }
  // 即時制同時只能進行一桌：示範人到齊前，先讓一開始就在對戰的即時制（t-1004）結束
  const endPlayingRealtime = () => {
    if (localStorage.getItem(STORAGE_KEY)) return
    const rest = initialMyTables.filter((item) => item.tableId !== 't-1004')
    localStorage.setItem(STORAGE_KEY, JSON.stringify(rest))
  }
  const joinWaiting = async (pace) => {
    if (pace === 'realtime') endPlayingRealtime()
    const { tables } = await run(getOpenTables({}))
    const target = tables.find((table) => table.status === 'waiting' && table.pace === pace)
    await run(joinTable(target.id))
    return target
  }

  it('starts a turn-based table I joined once it fills up 30 seconds later (MYTBL-11)', async () => {
    const { tables } = await run(getOpenTables({}))
    const target = tables.find((table) => table.status === 'waiting' && table.pace === 'turn')
    await run(joinTable(target.id))

    let mine = await run(getMyTables())
    expect(mine.queued.some((row) => row.tableId === target.id)).toBe(true)

    vi.setSystemTime(Date.now() + FILL_AFTER_MS)
    mine = await run(getMyTables())
    expect(mine.queued.some((row) => row.tableId === target.id)).toBe(false)
    expect(mine.playing.some((row) => row.tableId === target.id)).toBe(true)
  })

  it('keeps the tables that were already queued waiting (排隊中示範)', async () => {
    vi.setSystemTime(Date.now() + 60 * 60 * 1000)
    const promise = getMyTables()
    await vi.runAllTimersAsync()
    expect((await promise).queued.length).toBeGreaterThan(0)
  })

  it('refuses another realtime table while one is in play, but not turn-based ones (MYTBL-12)', async () => {
    const { tables } = await run(getOpenTables({}))
    const realtime = tables.find((table) => table.status === 'waiting' && table.pace === 'realtime')
    const turn = tables.find((table) => table.status === 'waiting' && table.pace === 'turn')
    const refused = joinTable(realtime.id).catch((error) => error)
    await vi.runAllTimersAsync()
    expect((await refused).code).toBe('busy')
    await run(joinTable(turn.id))
    const mine = await run(getMyTables())
    expect(mine.queued.some((row) => row.tableId === turn.id)).toBe(true)
    expect(mine.queued.some((row) => row.tableId === realtime.id)).toBe(false)
  })

  it('asks me to confirm a realtime table once it fills up, still listed as queued (MYTBL-13)', async () => {
    const target = await joinWaiting('realtime')
    vi.setSystemTime(Date.now() + FILL_AFTER_MS)
    const mine = await run(getMyTables())
    expect(mine.playing.some((row) => row.tableId === target.id)).toBe(false)
    expect(mine.queued.some((row) => row.tableId === target.id)).toBe(true)
    expect(mine.confirming[0]).toMatchObject({ tableId: target.id, status: 'confirming' })
    expect(mine.confirming[0].players).toHaveLength(target.seats.max - 1)
  })

  it('starts only after I and everyone else confirmed, leaving my other realtime queues (MYTBL-12)', async () => {
    const other = await joinWaiting('realtime')
    vi.setSystemTime(Date.now() + 1000)
    const target = await joinWaiting('realtime')
    // 兩桌都到齊、等確認，按其中一桌
    vi.setSystemTime(Date.now() + FILL_AFTER_MS)
    await run(getMyTables())
    await run(acceptTable(target.id))
    let mine = await run(getMyTables())
    const waiting = mine.confirming.find((row) => row.tableId === target.id)
    expect(waiting.accepted).toBe(true)
    expect(waiting.players.some((player) => !player.confirmed)).toBe(true)

    // 其他人在前 16 秒內陸續確認
    vi.setSystemTime(Date.now() + 16000)
    mine = await run(getMyTables())
    const started = mine.playing.find((row) => row.tableId === target.id)
    expect(started.autoLeft).toBeGreaterThanOrEqual(1)
    expect(mine.queued.some((row) => row.tableId === other.id)).toBe(false)
    // 之前進行中的即時制（假資料的 t-1004）當作已經玩完：進行中只剩這一桌即時制
    const live = mine.playing.filter((row) => row.table.pace === 'realtime')
    expect(live.map((row) => row.tableId)).toEqual([target.id])
  })

  it('drops a table I did not confirm in time', async () => {
    const target = await joinWaiting('realtime')
    vi.setSystemTime(Date.now() + FILL_AFTER_MS)
    await run(getMyTables())
    vi.setSystemTime(Date.now() + CONFIRM_MS)
    const mine = await run(getMyTables())
    expect(mine.queued.some((row) => row.tableId === target.id)).toBe(false)
    expect(mine.confirming).toEqual([])
  })

  // 重新整理後，刷新時新開的桌只剩 localStorage 裡的 id（t-1900 是即時制）
  const storeUnknownTable = (item) =>
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify([
        { tableId: 't-1900', isMyTurn: false, joinedAt: new Date().toISOString(), ...item },
      ]),
    )

  it('still loads a table waiting for confirmation that was opened before a reload', async () => {
    storeUnknownTable({
      status: 'confirming',
      confirmBy: new Date(Date.now() + CONFIRM_MS).toISOString(),
    })
    const mine = await run(getMyTables())
    expect(mine.confirming.map((row) => row.tableId)).toEqual(['t-1900'])
  })

  it('still asks to confirm a queued realtime table that was opened before a reload', async () => {
    storeUnknownTable({ status: 'queued', fillsAt: new Date(Date.now()).toISOString() })
    const mine = await run(getMyTables())
    expect(mine.playing).toEqual([])
    expect(mine.confirming.map((row) => row.tableId)).toEqual(['t-1900'])
  })

  it('puts me back in the queue when someone else never confirms', async () => {
    window.history.replaceState(null, '', '/?scenario=decline')
    const target = await joinWaiting('realtime')
    vi.setSystemTime(Date.now() + FILL_AFTER_MS)
    await run(getMyTables())
    window.history.replaceState(null, '', '/')
    await run(acceptTable(target.id))
    vi.setSystemTime(Date.now() + CONFIRM_MS)
    const mine = await run(getMyTables())
    expect(mine.playing.some((row) => row.tableId === target.id)).toBe(false)
    expect(mine.queued.find((row) => row.tableId === target.id).status).toBe('queued')
  })
})
