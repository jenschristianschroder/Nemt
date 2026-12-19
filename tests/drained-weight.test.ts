import { test } from 'node:test'
import assert from 'node:assert/strict'
import { details, dinner, plus, seed, shopping } from '../lib/model'
import { matchStock, stockCatalog } from '../lib/pantry'
import { recipes, shoppingLabel } from '../lib/recipes'
import { shoppingSummary } from '../lib/shopping-summary'
import { tripItems, wholeWeek } from '../lib/trip'

const start = '2026-03-23'
const names = { chick: 'Kikærter', bean: 'Sorte bønner' }

test('all chickpea and black bean recipes explain draining in the cooking steps', () => {
  const s = seed(start)
  for (const [key, name] of Object.entries(names)) {
    const ids = recipes.flatMap((recipe, id) => (recipe.ingredients[key] ? [id] : []))
    assert(ids.length > 0)
    for (const id of ids) {
      const recipe = recipes[id]
      const info = details(s, start, dinner(s, id))
      assert.match(info.steps[0][1], /Dræn væsken inden brug/, recipe.title)
      assert.match(info.steps[0][1], key === 'chick' ? /kikærterne/ : /de sorte bønner/, recipe.title)
      assert.equal(info.ingredients[key], recipe.ingredients[key] * 3)
      assert.equal(info.steps.length, recipe.steps.length)
    }
    const catalog = stockCatalog(s)
    assert.equal(matchStock(catalog, name)?.id, key)
    assert.equal(matchStock(catalog, name + ', drænet')?.id, key)
  }
})

test('weekly, selected and shared shopping lists use plain names and the drained weight per can', () => {
  const s = seed(start)
  const end = plus(start, 1)
  s.meals = { [start]: dinner(s, 1), [end]: dinner(s, 2) }
  const store = s.settings.store
  for (const [key, name] of Object.entries(names)) {
    const itemKey = start + ':' + key
    const item = shopping(s, start).find((v) => v.k === key)!
    assert.equal(item.name, name)
    assert.equal(item.total, 420)
    assert.equal(item.pack, 240)
    assert.equal(item.packs, 2)
    s.pantry[itemKey] = 20
    s.bought[itemKey] = 40
    s.matches[item.matchKey] = {
      store,
      name: name + ', drænet',
      pack: 180,
      at: '',
      terms: '',
      until: '',
    }
    const line = () => tripItems(s, wholeWeek(start)).find((v) => v.k === key)!
    assert.equal(line().packs, 2)
    s.pantry[itemKey] = 19
    assert.equal(line().packs, 3)
    const list = shoppingSummary(s, { start, end }, 'https://nemt.example')
    assert.deepEqual(
      list.toBuy.find((v) => v.name === name),
      {
        name,
        unit: 'g',
        needed: 420,
        missing: 361,
        packSize: 180,
        packs: 3,
      },
    )
    s.manual[itemKey] = { name: name + ', drænet', amount: 20, pack: 240, unit: 'g', aisle: 2 }
    assert.equal(line().name, name)
    assert.equal(line().total, 440)
    assert.equal(shoppingLabel(key, line().product!.name), name)
    assert.equal(
      shoppingLabel(key, 'Økologiske ' + name + ', drænet'),
      'Økologiske ' + name + ', drænet',
    )
  }
})
