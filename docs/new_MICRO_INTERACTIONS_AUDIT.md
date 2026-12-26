# Micro-interactions: audit and implementation

Every movement answers something the person did, or real data arriving. Nothing loops for decoration, nothing delays a request, and a success state is drawn only from what the server returned.

## Shared pieces

| Piece | Purpose |
|---|---|
| `services/newMotionRules.ts` (+ test) | Timings and the pure rules: which rows are new, count changes, near-end-of-chat |
| `theme/newReducedMotion.ts` | Reduced-motion setting, read everywhere |
| `theme/newMotionPressable.tsx` | Press response for every pressable; `NewMotionStill` switches it off (used around the bottom navigation) |
| `theme/newFieldFocus.ts` | Field focus feedback |
| `components/motion/*` | Fresh rows, reveal, row removal, numbers, badges, heart, tick, progress, page entry, fly-to-cart, chat jump chip |

## Audit

| Screen / component | Before | Trigger | Micro-interaction now | What the person gets |
|---|---|---|---|---|
| All buttons and cards | Instant, no press response | Press | Slight scale down, then release | The tap was felt |
| Form submit buttons | Label changed abruptly | Request running / finished | Spinner; button locked while busy | No double submits |
| Text fields, checkboxes | Hard switch | Focus, tick, error | Soft focus border, drawn tick, message reveals | Clear validation |
| Toasts | Plain text | Real result | Slides in with a tick or warning icon by tone | Success and failure differ |
| Product and combo tiles, product page, Explore, taste results | Count changed silently | Add accepted by the cart store | Image travels to the cart icon, count pops, "Added" | The item visibly went in; a double tap adds once |
| Cart | Rows vanished, totals jumped | Quantity, removal, promo | Digits roll, row collapses, totals count, promo reveals | Changes are easy to follow |
| Wishlist | Icon swap | Saved state changes | Heart fills with a small pop; removed card collapses | Matches the saved list |
| Notifications (all roles) | Appeared abruptly | New notification from the server | New row slides in once, badge pops | New is distinguishable; never replays |
| Pages (all four role stacks) | Hard cut on web | Navigation | Short fade and rise, once | Continuity |
| Search, filters, accordions | Content jumped | Focus, open, select | Reveal and colour change | Position is kept |
| Taste questionnaire | Hard swap | Next / back | Question swap, progress fill | Direction is clear |
| Order and delivery timelines | Static | Stored status | Steps fill to the stored status | Progress is readable |
| Receipt | Tear on paper tap | Tap on the paper | Unchanged | Never automatic, data untouched |
| Manufacturer dashboards, planner, reports | Numbers jumped | Data loaded or changed | Numbers count, bars fill | Change is noticed |
| Production, maturation, publish | Static steps | Stored stage | Step colour, checklist tick, published batch slides in | Reflects the database |
| Admin approvals | Card vanished | Approval or rejection saved | Card collapses, badge swaps | Decision is confirmed |
| Supplier hub, requests, invoices, inbox | Appeared abruptly | New request or message | New row slides in, details reveal | New work stands out |
| Shop Owner requests, stock, conversations | Appeared abruptly | New data | New row slides in, status pill changes | Same |
| Business chat (both chats) | New bubble jumped in | Realtime message | New bubble rises once; history stays still; "New message" chip when reading older messages | Reading is not interrupted |
| Quotation cards | Status text swapped | Stored status | Status pill swap, details reveal | Matches the server |
| Payment cards | Static | Server-verified PAID | Success tick only then | No false success |

## Fixed along the way

- In manufacturer/supplier chat, a read receipt scrolled the conversation and would have counted as an unseen message. It no longer does either.

## Not implemented, and why

- **Bottom navigation and tab switching**: excluded by instruction. Component files are unchanged.
- **Vibration (haptics)**: needs `expo-haptics`, a new native dependency and a new app build.
- **Colour fades on phones**: these use CSS transitions, so they run on web; phones switch colours at once.
- **Supplier publish screen**: keeps its toast; a success screen would have delayed the redirect.
- **Manufacturer chat inbox**: no slide-in for new rows, only buttons and badges.
- **Login and shared pages**: no page entry on web, as the root navigator was left alone.
- **Home carousel**: no position dots, as they would be a new design element.

## Performance and compatibility

- Movement uses transform and opacity where possible. Collapsing rows and reveals animate height, briefly.
- Reduced motion shows the final state straight away.
- Web scrolling measured the same before and after (median 16.7 ms a frame, at 390 and 1280 px wide).
- Android and iOS bundles compile. The movement itself has not been seen on a physical phone.
- No new dependency, database, RLS, Edge Function or Razorpay change.
