# 21st.dev daily components: backlog

The free 21st.dev plan allows 2 component downloads a day (searching is free). Each day the
scheduled job takes the next two unchecked rows, downloads them with `get_component`, adapts them
to Munshi (the tokens in `apps/web/src/app/globals.css`, the kit in `src/components/ui/kit.tsx`,
real data, no new heavy dependencies), checks them, and commits to the `ui/21st-daily` branch.
Nothing goes to `main` or the live site until the owner says so.

Ids are 21st.dev component ids (search results, 2026-12-05). Prefer components that need only
`motion` and `lucide-react`, which Munshi already has.

| Day | Page | Component (21st id) | What it becomes in Munshi | Status |
|---|---|---|---|---|
| 1 | Dashboard | KPI Stat Card (47840) | Udhaar out, collected and sales tiles with count-up, change badge, 7/30-day sparkline | done (5 Dec) |
| 1 | Dashboard | Timeline (35051) | "What Munshi did": the agent's actions from audit_log, grouped by day | done (5 Dec) |
| 2 | Online store | Product Card (46375) | Storefront product tiles: price, stock left, add to cart | done (2026-12-06) |
| 2 | Order page | Order Tracking (48095) | Animated placed → paid → packed → out → delivered tracker | done (2026-12-19) |
| 3 | Counter | Interactive Checkout (109) | The till's bill panel with animated totals | done (2026-12-19) |
| 3 | Counter | Receipt Checkout (49034) | The "paid" screen as a printed receipt | done (2026-12-20) |
| 4 | Products & GST | Sortable Table (23561) | Stock table whose rows animate when sorted | done, built for Munshi (2026-12-22) |
| 4 | Everywhere | Empty State (27575) | Shared animated empty state in the kit | done, built for Munshi (2026-12-23) |
| 5 | Landing | Bento Grid (47373) | "What Munshi does" bento of features | skipped (redesign) |
| 5 | Landing | Testimonials Marquee (31653) | Shop-owner quotes scrolling in two rows | skipped (redesign) |
| 6 | Welcome | Onboarding Stepper (47854) | Welcome page as a 3-step setup (shop, language, first customer) | done (2026-12-22) |
| 6 | Chat | Chat Messages (20129) | Message bubbles and typing indicator | done (2026-12-23) |
| 7 | Suppliers | Bento Card Payment (46789) | Supplier payment lifecycle card with stepper and status chips | done (2026-12-25) |
| 7 | Settings | Animated Tabs (24930) | Settings split into tabs (Sign-in, API tokens, Shop) | skipped (redesign) |

Stop when this table is done, or earlier if the pages look finished: the job deletes itself.

## Notes for later days

- `next.config.ts` runs every `.css` file through Tailwind as plain CSS, so CSS modules (`*.module.css`) lose their
  class names. When a 21st component ships a CSS module, rename it to a plain `.css` file with a prefix (see
  `components/ui/timeline.css`, `tl-*`) and map the names in the component.
- Prettier is not used in this repo; don't run it on existing files.
- Downloading needs no script: the 21st connector's `find` with an `id` returns the code (2 a day).
- The order tracker only shows what Munshi knows (placed, paid, the usual 30 minutes). Real packed / out for delivery
  steps need the shop to mark them first.
- 22 Dec redesign: the look is a khata, not the indigo theme. Red cloth spine (`bahi-cloth`), white pages, blue ink for
  actions, marigold for the brand, Anek type, one light theme. Components from here on must fit it: no gradients, glows,
  tracked-out capitals or fade-up entrances. Check pages at 1080 x 486, the owner's laptop, first.
- The bento (47373), testimonials (31653) and animated tabs (24930) no longer suit the redesigned pages; skip them.
