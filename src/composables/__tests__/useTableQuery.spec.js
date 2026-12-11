import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import { createRouter, createMemoryHistory } from 'vue-router'
import { useTableQuery } from '../useTableQuery'

async function read(url) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/tables', component: {} }],
  })
  router.push(url)
  await router.isReady()
  let result
  mount(
    {
      setup() {
        result = useTableQuery()
        return () => null
      },
    },
    { global: { plugins: [router] } },
  )
  return result
}

describe('useTableQuery：手改網址也不會壞', () => {
  it('takes the first value when a parameter appears twice', async () => {
    const { params } = await read('/tables?q=a&q=b&mode=arena&mode=simple&pace=turn&pace=turn')
    expect(params.value).toMatchObject({ query: 'a', mode: ['arena'], pace: ['turn'] })
  })

  it('ignores names every object has', async () => {
    const { params } = await read('/tables?mode=toString&pace=constructor&sort=valueOf')
    expect(params.value).toMatchObject({ mode: [], pace: [], sort: 'newest' })
  })
})
