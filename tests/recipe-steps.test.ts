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
  const ready = { step: 1, body: 'Skræl ' + first + ', og skær i tern. ' + draft.steps[0].body }
  const cook = {
    step: 2,
    body: 'Rist karryen og svits tern af ' + first + '. Tilsæt kikærter. Lad det simre under omrøring.',
  }
  const finish = { step: 3, body: draft.steps[2].body + ' Drys evt. med ' + last + '.' }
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
      {
        name: 'Pastinak',
        amount: 40,
        unit: 'g',
        optional: false,
        marker: '{9}',
        rendersAs: 'pastinak',
      },
      {
        name: 'Persille',
        amount: 1,
        unit: 'bundt',
        optional: true,
        marker: '{10}',
        rendersAs: 'persille',
      },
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

test('rewrites whole steps together and preserves order, titles and timers', () => {
  const { draft, ready, cook, finish, read } = example()
  const original = structuredClone(draft.steps)
  const result = read({ revisions: [finish, ready, cook] })
  assert('steps' in result)
  assert.deepEqual(result.steps, [
    { ...original[0], body: 'Skræl pastinak, og skær i tern. ' + original[0].body },
    {
      ...original[1],
      body: 'Rist karryen og svits tern af pastinak. Tilsæt kikærter. Lad det simre under omrøring.',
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
    [{ ...ready, step: 999 }, finish],
    [{ ...ready, step: 0 }, finish],
    [ready, { ...finish, body: 'Tilsæt ' + last + '.' }],
    [ready, finish, { ...cook, body: 'Tilsæt {1}.' }],
    [ready, finish, { ...cook, body: 'Tilsæt {11}.' }],
    [ready, finish, { ...cook, body: 'Tilsæt noget.' }],
    [ready, finish, { ...cook, body: 'Tilsæt 50 g ' + first + '.' }],
    [ready, finish, { ...cook, body: '<script>' + first + '</script>' }],
    [ready, finish, { ...cook, body: 'Se https://example.com ' + first }],
    [ready, finish, { ...cook, body: 'x'.repeat(995) + first }],
    [{ ...ready, minutes: 120 }, finish],
  ])
    assert.throws(() => read({ revisions: invalid }))
  assert.throws(() => read({ revisions: [ready, finish], steps: [] }))
  assert.deepEqual(draft, original)
})

test('drained corn flows from prep to bean filling to assembly in the built-in cauliflower tacos', () => {
  const s = seed('2026-03-23')
  const draft = startRecipe(
    s,
    recipes.findIndex((r) => r.title === 'Tacos med sprød blomkål'),
  )
  draft.lines.push({ key: 'corn', amount: 140, unit: 'g' })
  const data = chefInput.parse(stepRequest(s, draft, ['corn']))
  const req = openAIRequest(data)
  const brief = JSON.parse(String(req.input))
  const corn = brief.ingredients.at(-1)
  assert.equal(corn.name, 'Majs, drænet')
  assert.equal(corn.rendersAs, 'majs')
  assert.deepEqual(
    brief.steps,
    draft.steps.map((step, i) => ({ step: i + 1, ...step })),
  )
  const [prep, cook, serve] = draft.steps
  const revisions = [
    { step: 1, body: prep.body + ' Lad ' + corn.marker + ' dryppe af.' },
    {
      step: 2,
      body: cook.body.replace(
        ' og mos dem.',
        ', mos dem og vend ' + corn.marker + ' i. Varm fyldet igennem.',
      ),
    },
    {
      step: 3,
      body: serve.body.replace(
        'Smør de varme majstortillaer med bønner.',
        'Fordel bønnefyldet med ' + corn.marker + ' på de varme majstortillaer.',
      ),
    },
  ]
  const read = (changes: typeof revisions) =>
    readResult(data, [
      { content: [{ type: 'output_text', text: JSON.stringify({ revisions: changes }) }] },
    ])
  const result = read(revisions)
  assert('steps' in result)
  assert.equal(result.steps[0].body, prep.body + ' Lad majs dryppe af.')
  assert.equal(
    result.steps[1].body,
    cook.body.replace(' og mos dem.', ', mos dem og vend majs i. Varm fyldet igennem.'),
  )
  assert.equal(
    result.steps[2].body,
    serve.body.replace(
      'Smør de varme majstortillaer med bønner.',
      'Fordel bønnefyldet med majs på de varme majstortillaer.',
    ),
  )
  assert.throws(() => read([{ step: 3, body: 'Drys med ' + corn.marker + '.' }]))
  assert.throws(() => read([{ step: 2, body: 'Varm ' + corn.marker + '.' }]))
  assert.throws(() => read([{ step: 1, body: revisions[0].body.replace('220', '250') }]))
  assert.throws(() =>
    read([{ step: 1, body: revisions[0].body + ' Lad ' + corn.marker + ' dryppe af.' }]),
  )
  assert.throws(() =>
    read([
      { step: 3, body: 'Fordel den snittede rødkål, sprød blomkål og {10} ovenpå. ' + serve.body },
    ]),
  )
  assert.throws(() =>
    read([
      { step: 2, body: 'Skyl {10} og vend dem med blomkålen i olie og spidskommen. ' + cook.body },
    ]),
  )
  const partial = read(revisions.slice(1))
  assert('steps' in partial)
  assert.deepEqual(partial.steps[0], prep)
})
