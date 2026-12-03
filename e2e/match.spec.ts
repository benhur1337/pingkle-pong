import { expect, test, type Page } from "@playwright/test";

/**
 * Two players in one browser, linked by the BroadcastChannel transport
 * (`?transport=local`), so the test needs no signaling server or WebRTC.
 */

const score = (page: Page, who: "you" | "opponent") =>
  page.getByTestId(`score-${who}`);

async function openRoom(page: Page) {
  await page.goto("/?transport=local");
  await page.getByRole("button", { name: "Create a room" }).click();
  await expect(page.getByText("Waiting for an opponent")).toBeVisible();
  return page.getByTestId("invite-link").inputValue();
}

test("lobby creates a room with a shareable invite link", async ({ page }) => {
  const invite = await openRoom(page);
  expect(invite).toMatch(/\/play\/[A-Z0-9]{5}\?transport=local$/);
  expect(page.url()).toContain("host=1");
});

test("two players join, serve, rally and agree on the score", async ({ context }) => {
  const host = await context.newPage();
  const guest = await context.newPage();
  const errors: string[] = [];
  for (const p of [host, guest]) p.on("pageerror", (e) => errors.push(String(e)));

  const invite = await openRoom(host);
  await guest.goto(invite);

  // Joining starts the match: countdown, then the host serves.
  await expect(host.getByText("Your serve")).toBeVisible({ timeout: 15_000 });
  await expect(guest.getByText("Opponent is serving")).toBeVisible();
  await expect(score(host, "you")).toHaveText("0");

  // Point 1: the host serves and the guest lets it go -> double bounce.
  await host.keyboard.press("KeyP");
  await expect(host.getByTestId("callout")).toHaveText(/double bounce/i, {
    timeout: 10_000,
  });
  await expect(score(host, "you")).toHaveText("1");
  await expect(score(guest, "opponent")).toHaveText("1");
  await expect(score(guest, "you")).toHaveText("0");

  // Point 2: the host serves again, now from their left, so the ball arrives
  // on the guest's backhand side. The guest swings until the return goes back
  // over, and the host lets it bounce twice.
  await expect(host.getByText("Your serve")).toBeVisible({ timeout: 10_000 });
  await host.keyboard.press("KeyP");
  await guest.bringToFront(); // browsers pause rendering in background tabs
  // Step in to meet the ball, as a player would.
  await guest.keyboard.down("KeyW");
  await guest.waitForTimeout(150);
  await guest.keyboard.up("KeyW");
  const deadline = Date.now() + 8_000;
  while (Date.now() < deadline) {
    if (await guest.getByTestId("callout").isVisible()) break;
    await guest.keyboard.press("KeyO");
    await guest.waitForTimeout(90);
  }
  await expect(score(guest, "you")).toHaveText("1", { timeout: 10_000 });
  await expect(score(host, "opponent")).toHaveText("1");
  await expect(score(host, "you")).toHaveText("1");

  // The rally winner serves next.
  await expect(guest.getByText("Your serve")).toBeVisible({ timeout: 10_000 });
  await expect(host.getByText("Opponent is serving")).toBeVisible();

  expect(errors).toEqual([]);
});

test("a third player is told the room is full", async ({ context }) => {
  const host = await context.newPage();
  const guest = await context.newPage();
  const third = await context.newPage();
  const invite = await openRoom(host);
  await guest.goto(invite);
  await expect(guest.getByText("Opponent is serving")).toBeVisible({ timeout: 15_000 });
  await third.goto(invite);
  await expect(third.getByText("Room is full")).toBeVisible({ timeout: 10_000 });
});

test("the host pauses when the guest leaves and resumes when they return", async ({ context }) => {
  const host = await context.newPage();
  const guest = await context.newPage();
  const invite = await openRoom(host);
  await guest.goto(invite);
  await expect(host.getByText("Your serve")).toBeVisible({ timeout: 15_000 });

  await guest.close();
  await expect(host.getByText("Opponent disconnected")).toBeVisible({ timeout: 10_000 });

  const back = await context.newPage();
  await back.goto(invite);
  await expect(host.getByText("Your serve")).toBeVisible({ timeout: 15_000 });
  await expect(back.getByText("Opponent is serving")).toBeVisible();
});
