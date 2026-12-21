import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chefInput, openAIRequest, readResult } from '../lib/chef'
import { seed } from '../lib/model'
import { startRecipe, stepRequest } from '../lib/recipe-edit'
import { recipes } from '../lib/recipes'

function example() {
  const s = seed('2026-03-23')
  const own = 'own-' + 'b'.repeat(32)
  s.ownFoods = { [own]: { name: 'Pastinak', unit: 'g', diet: 'vegan' } }
  const draft = startRecipe(s, 1)
  draft.sources = [{ title: 'Private source', url: 'https://example.com' }]
  draft.steps[1].body = 'Rist karryen. Tilsæt kikærter. Lad det simre under omrøring.'
  draft.lines.push(
    { key: own, amount: 40, unit: 'g' },
    { key: 'pars', amount: 1, unit: 'bundt', optional: true },
  )
  const added = [own, 'pars']
  const payload = stepRequest(s, draft, added)
  const data = chefInput.parse(payload)
  const req = openAIRequest(data)
  assert(typeof req.input === 'string')
  const brief = JSON.parse(req.input)
  const first = brief.ingredients.at(-2).marker
  const last = brief.ingredients.at(-1).marker
  const ready = {
    after: '',
    position: brief.steps[0].slots[0].position,
    text: 'Skræl ' + first + ', og skær i tern.',
  }
  const cook = {
    after: '',
    position: brief.steps[1].slots[1].position,
    text: 'Svits ' + first + ' med karryen.',
  }
  const finish = {
    after: '',
    position: brief.steps[2].slots.at(-1).position,
    text: 'Drys evt. med ' + last + '.',
  }
  const read = (output: unknown) =>
    readResult(data, [{ content: [{ type: 'output_text', text: JSON.stringify(output) }] }])
  return { s, draft, payload, req, first, last, ready, cook, finish, read }
}

test('editor sends just the recipe, with markers only for newly added foods', () => {
  const { s, draft, payload, req } = example()
  assert(!('tools' in req))
  assert.equal(req.text?.format.strict, true)
  const brief = JSON.parse(String(req.input))
  assert.deepEqual(
    brief.ingredients.filter((i: { marker?: string }) => i.marker),
    [
      { name: 'Pastinak', amount: 40, unit: 'g', optional: false, marker: '{9}' },
      { name: 'Persille', amount: 1, unit: 'bundt', optional: true, marker: '{10}' },
    ],
  )
  assert.doesNotMatch(
    JSON.stringify(req.input),
    /own-|Datter|people|prep|example\.com|sources|household|saved/,
  )
  assert(!chefInput.safeParse(stepRequest(s, draft, [])).success)
  assert(!chefInput.safeParse({ ...payload, people: s.people }).success)
  assert(!chefInput.safeParse({ ...payload, steps: [] }).success)
  assert(
    !chefInput.safeParse({ ...payload, ingredients: Array(61).fill(payload.ingredients.at(-1)) })
      .success,
  )
  for (const [id] of recipes.entries()) {
    const original = startRecipe(s, id)
    original.lines.push(draft.lines.at(-2)!)
    assert(
      chefInput.safeParse(stepRequest(s, original, [original.lines.at(-1)!.key])).success,
      original.title,
    )
  }
})

test('inserts at sentence boundaries and preserves original text, order, titles and timers', () => {
  const { draft, ready, cook, finish, read } = example()
  const original = structuredClone(draft.steps)
  const result = read({ insertions: [finish, ready, cook] })
  assert('steps' in result)
  assert.deepEqual(result.steps, [
    { ...original[0], body: 'Skræl pastinak, og skær i tern. ' + original[0].body },
    {
      ...original[1],
      body: 'Rist karryen. Svits pastinak med karryen. Tilsæt kikærter. Lad det simre under omrøring.',
    },
    { ...original[2], body: original[2].body + ' Drys evt. med persille.' },
  ])
  assert.deepEqual(draft.steps, original)
  assert.doesNotMatch(JSON.stringify(result), /\{\d+\}/)
})

test('rejects partial, misplaced or unsafe instructions without changing the draft', () => {
  const { draft, ready, cook, finish, first, last, read } = example()
  const original = structuredClone(draft)
  for (const invalid of [
    [],
    [ready],
    [finish],
    [ready, finish, ready],
    [{ ...ready, position: 999 }, finish],
    [{ ...ready, position: 0 }, finish],
    [ready, { ...finish, text: 'Tilsæt ' + last + '.' }],
    [ready, finish, { ...cook, text: 'Tilsæt {1}.' }],
    [ready, finish, { ...cook, text: 'Tilsæt {11}.' }],
    [ready, finish, { ...cook, text: 'Tilsæt noget.' }],
    [ready, finish, { ...cook, text: 'Tilsæt 50 g ' + first + '.' }],
    [ready, finish, { ...cook, text: '<script>' + first + '</script>' }],
    [ready, finish, { ...cook, text: 'Se https://example.com ' + first }],
    [ready, finish, { ...cook, text: 'x'.repeat(960) + first }],
    [{ ...ready, minutes: 120 }, finish],
  ])
    assert.throws(() => read({ insertions: invalid }))
  assert.throws(() => read({ insertions: [ready, finish], steps: [] }))
  assert.deepEqual(draft, original)
})

test('corn joins the existing roasting and serving actions exactly once', () => {
  const { payload } = example()
  const data = chefInput.parse({
    ...payload,
    ingredients: [{ name: 'Majs', amount: 100, unit: 'g', optional: false, added: true }],
    steps: [
      {
        title: 'Bag',
        minutes: 16,
        body: 'Vend små blomkålsbuketter i olie og spidskommen. Bag i 16 minutter.',
      },
      {
        title: 'Servér',
        minutes: 0,
        body: 'Fordel den snittede rødkål og sprød blomkål ovenpå. Servér med lime.',
      },
    ],
  })
  assert(data.action === 'steps')
  const brief = JSON.parse(String(openAIRequest(data).input))
  const roast = {
    position: brief.steps[0].slots[0].position,
    after: 'Vend små blomkålsbuketter',
    text: 'og {1}',
  }
  const serve = {
    position: brief.steps[1].slots[0].position,
    after: 'Fordel den snittede rødkål',
    text: ', {1}',
  }
  const read = (...insertions: unknown[]) =>
    readResult(data, [{ content: [{ type: 'output_text', text: JSON.stringify({ insertions }) }] }])
  const result = read(roast, serve, { position: roast.position, after: '', text: 'Skyl {1}.' })
  assert('steps' in result)
  assert.deepEqual(result.steps, [
    {
      ...data.steps[0],
      body: 'Skyl majs. Vend små blomkålsbuketter og majs i olie og spidskommen. Bag i 16 minutter.',
    },
    {
      ...data.steps[1],
      body: 'Fordel den snittede rødkål, majs og sprød blomkål ovenpå. Servér med lime.',
    },
  ])
  assert.throws(() => read(serve, serve))
  assert.throws(() => read({ ...roast, after: 'Vend små blom' }))
  assert.throws(() => read({ ...serve, after: roast.after }))
  assert.throws(() =>
    read({ ...serve, after: '', text: 'Fordel den snittede rødkål, sprød blomkål og {1} ovenpå.' }),
  )
  assert.throws(() =>
    read({ ...roast, after: '', text: 'Skyl {1} og vend dem med blomkålen i olie og spidskommen.' }),
  )
})
