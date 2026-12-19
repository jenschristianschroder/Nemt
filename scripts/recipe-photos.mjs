import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { z } from 'zod'
import reviews from '../lib/recipe-photos.json' with { type: 'json' }
import { drainedPulses, foods, illustration, photo, recipes } from '../lib/recipes.ts'

const publicDir = new URL('../public/', import.meta.url)
const read = (path) => readFileSync(new URL(path.slice(1), publicDir))
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
const plate = 'a8869212cc812e04f8a81be25f9babecd3225fed0bc7c78b7fa169c80c1b5720'
const approval = z.strictObject({
  visible: z.array(z.string()).min(1),
  approved: z.string().regex(/^[a-f0-9]{64}$/),
})
const hold = z.strictObject({ hold: z.string().trim().min(1) })

// Observations come from inspecting the photo, independently of the recipe.
// Bind those observations to the finished recipe, ingredient definitions and actual bytes.
export function version(id, recipe, bytes, visible) {
  const definitions = Object.keys(recipe.ingredients).map((key) => [
    key,
    foods[key],
    drainedPulses[key],
  ])
  return digest(JSON.stringify({ id, recipe, definitions, image: digest(bytes), visible }))
}

export function verifyPhoto(id, recipe, bytes, review) {
  if (!approval.safeParse(review).success) throw Error('Photo needs review for #' + id)
  for (const key of review.visible) {
    if (!Object.hasOwn(recipe.ingredients, key) || !(recipe.ingredients[key] > 0) || !foods[key])
      throw Error('Photo #' + id + ' shows missing ingredient ' + key)
  }
  if (review.approved !== version(id, recipe, bytes, review.visible))
    throw Error('Recipe or photo changed for #' + id + '. Review again before publication.')
}

export function checkPhotos(catalogue = recipes) {
  if (illustration !== '/food/ai.svg' || digest(read(illustration)) !== plate)
    throw Error('Review the generic illustration before publication')
  const files = new Set(readdirSync(new URL('food/', publicDir)))
  files.delete('ai.svg')
  let approved = 0
  for (const [id, recipe] of catalogue.entries()) {
    const review = reviews[id]
    const path = photo(id).split('?')[0]
    if (path === illustration && hold.safeParse(review).success) continue
    const name = id + '.webp'
    if (path !== '/food/' + name || !files.delete(name))
      throw Error('Missing reviewed photo for #' + id)
    verifyPhoto(id, recipe, read(path), review)
    approved++
  }
  if (files.size) throw Error('Unreviewed files in public/food: ' + [...files].join(', '))
  if (Object.keys(reviews).length !== catalogue.length) throw Error('Stale photo review entries')
  return { approved, held: catalogue.length - approved }
}

if (import.meta.main) {
  const [number, ...visible] = process.argv.slice(2)
  if (number === undefined) {
    const result = checkPhotos()
    console.log('Checked Nemt recipe photos.', result)
  } else {
    // Print a single candidate for the reviewer. Never rewrite approvals from the catalogue.
    const id = Number(number)
    if (!Number.isInteger(id) || !recipes[id] || !visible.length)
      throw Error('Provide one recipe ID followed by the ingredient keys seen in the photo')
    const bytes = read('/food/' + id + '.webp')
    const review = { visible, approved: version(id, recipes[id], bytes, visible) }
    verifyPhoto(id, recipes[id], bytes, review)
    console.log(JSON.stringify({ [id]: review }))
  }
}
