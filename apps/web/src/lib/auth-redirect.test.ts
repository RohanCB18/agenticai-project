import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { afterSignIn, safeNext } from "./auth-redirect";

describe("safeNext", () => {
  it("keeps same-site paths", () => {
    expect(safeNext("/dashboard/settings?x=1")).toBe("/dashboard/settings?x=1");
  });
  it("refuses other sites and odd values", () => {
    for (const v of ["https://evil.test", "//evil.test", "/\\evil.test", "", null, 5]) expect(safeNext(v)).toBe("/dashboard");
  });
});

const withUser = (metadata: Record<string, unknown> | null) =>
  ({ auth: { getUser: async () => ({ data: { user: metadata ? { user_metadata: metadata } : null } }) } }) as unknown as SupabaseClient;

describe("afterSignIn", () => {
  it("goes straight on when the shop has a name", async () => {
    expect(await afterSignIn(withUser({ shop_name: "Lakshmi Stores" }), "/chat")).toBe("/chat");
  });
  it("stops at the welcome page for a Google, GitHub or emailed-code sign-up", async () => {
    expect(await afterSignIn(withUser({ full_name: "Lakshmi" }), "/chat")).toBe("/welcome?next=%2Fchat");
    expect(await afterSignIn(withUser({ shop_name: "  " }), "https://evil.test")).toBe("/welcome?next=%2Fdashboard");
  });
});
