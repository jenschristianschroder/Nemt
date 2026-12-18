# Nemt handoff: pantry capture and Dot integration

These are product notes, not an implementation or a requirement to change work already in progress. The pantry UI and the Dot connection are separate tracks. Keep the existing Danish UI labels and use synthetic household data in tests.

## 1. Quick pantry entry: Indkøb → Det har jeg

**Goal:** Add ingredients already on hand without opening one shopping row at a time. Review once, then update what remains to buy.

- **Smart list:** Put outstanding ingredients from the selected dinners first. Then offer recent items, favourites and search. Let the user pick several items in one pass. Keep exact ingredient identities distinct: milk is not coconut milk, and canned tomatoes are not passata.
- **Type or speak:** Accept a batch such as “seks æg, en halv liter mælk og to dåser tomater” and show editable rows. Start with phone keyboard dictation as an easy voice option. Convert units only when the ingredient and conversion are known. Do not invent a can size.
- **Scan fridge:** Take or choose one whole-fridge photo. Show a short **Ser ud til** group and an optional **Måske** group with one or two plausible choices per uncertain item. Nothing is selected by default. Omit unrecognisable items. Do not guess hidden contents, amounts in open containers, freshness or expiry.
- **Review and exit:** Use the same review sheet for list, text, voice, and photos. **Færdig** saves only chosen rows; **Spring foto over** and closing leave stock unchanged. Keep exit visible while a scan runs. A late response after dismissal must not reopen the sheet, write stock, or surface a stale error. Offer undo after saving and keep a list/text fallback if the camera or image format fails.
- **Stock semantics:** Reuse the current numeric weekly pantry path in [the shopping UI](../app/shop.tsx) and [model](../lib/model.ts). Update stock, never purchases. Confirming the same total twice is idempotent; “add more” is separate. If the person only confirms presence, keep that separate from the numeric pantry amount. It must not lower shopping demand or create a shopping line. Until there is a separate representation, keep presence-only suggestions in review rather than fabricating a number. For a Sunday–Monday view, show the destination week and apply one quantity to one week only. Durable inventory/carryover is a separate feature.
- **Photo handling:** Explain before cloud analysis that the chosen photo will be sent for processing. Do not store original photos in Nemt by default. Use synthetic photos in testing, including one real iPhone smoke test with a dense shelf, rotated image, and a decode failure.

**First slice:** Smart list and typed/dictated batch entry to the existing weekly quantity model. Add whole-fridge scanning to that review flow next; do not make a cloud call necessary for manual entry.

**Acceptance checks:** Six eggs confirmed twice stays six, with purchased counts unchanged. Milk with unknown quantity does not reduce a shopping need. A yoghurt/skyr guess can be ignored without any edit. One carton in a cross-week view gets counted once. Skip during upload leaves the saved plan and stock unchanged after the delayed response arrives.

## 2. Read-only Dot connection

**First milestone:** A small, household-scoped `get_dinner(date)` MCP tool returning the saved dish, dinner time, caller-relevant prep or cooking role, pending-plan status if useful, and a link into Nemt. Distinguish no dinner, a skipped dinner, and an unavailable read. Reuse server-side rules without exposing the full family sync payload. Use revocable, household-scoped access; do not expose calendar titles or locations, individual diet or allergy details, cookies, or provider keys. Verify with a disposable household that a caller cannot read another household. Then check whether the tool can actually be called from the intended Dot. A **Copy dinner summary** button is a useful fallback.

**Later, if the first milestone works:**

1. `get_shopping_list(start, end)` returns saved-plan shortfalls and pack sizes using Nemt’s existing calculation. Leave product matching to the existing Goma flow and do not write shopping or cart state.
2. `get_dinner_changes(since)` returns changes that require a decision, such as a late reply changing portions or a missing cook. Verify scheduled access before enabling alerts. Distinguish a failed check from no changes.
3. Consider a narrowly scoped write for the caller’s own dinner reply. Show any resulting attendance, portion or shopping changes for review rather than silently rewriting the saved meal plan.
