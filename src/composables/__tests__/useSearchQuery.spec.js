import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import { createRouter, createMemoryHistory } from 'vue-router'
import { useSearchQuery } from '../useSearchQuery'

async function read(url) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/search', name: 'search', component: {} }],
  })
  router.push(url)
  await router.isReady()
  let result
  mount(
    {
      setup() {
        result = useSearchQuery()
        return () => null
      },
    },
    { global: { plugins: [router] } },
  )
  return result
}

describe('useSearchQuery：手改網址也不會壞', () => {
  it('takes the first value when a parameter appears twice', async () => {
    const { query, sort } = await read('/search?q=a&q=b&sort=newest&sort=popular')
    expect(query.value).toBe('a')
    expect(sort.value).toBe('newest')
  })

  it('falls back to the default sort for names every object has', async () => {
    const { sort } = await read('/search?sort=constructor')
    expect(sort.value).toBe('popular')
  })
})
