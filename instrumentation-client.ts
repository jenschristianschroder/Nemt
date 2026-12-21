import { z } from 'zod'

// Configure before app schemas load. Even Zod's caught Function() feature
// probe would otherwise trigger a script-src violation in each document.
z.config({ jitless: true })
