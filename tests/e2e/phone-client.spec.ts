import { chromium, expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { mkdir } from "node:fs/promises";
import { MoguriSdk } from "@moguri-dev/sdk";
import { setupFixture } from "../fixture.ts";
import { GENERATED_LOGIN as LOGIN, generatedServe } from "../fixtures/phone-serve.ts";
import { desktopHost, DESKTOP_HOST_REASON } from "../fixtures/desktop-host.ts";

const require = createRequire(import.meta.url);
test.skip(!desktopHost, DESKTOP_HOST_REASON);

test("the bundled phone client pairs with the pinned SDK's gateway, sends, approves, stops and loses access when unpaired", async () => {
  const fixture = await setupFixture({ phone: { port: 0, staticDir: join(dirname(require.resolve("@moguri-dev/mobile-client/package.json")), "dist") } });
  const sdk = await new MoguriSdk(fixture.service.connection).ready(), phone = sdk.application.phone;
  let serve: Awaited<ReturnType<typeof generatedServe>> | undefined, browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  try {
    await fixture.configure();
    await phone.configure({ enabled: true, allowedLogins: [LOGIN] }, (await phone.status()).gateway.revision);
    serve = await generatedServe((await phone.status()).gateway.listening!.port);
    browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }), errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(serve.url);
    await page.getByLabel("Pairing code").fill((await phone.pair()).code);
    await page.getByLabel("Name for this phone").fill("Generated phone");
    await page.getByRole("button", { name: "Pair", exact: true }).click();
    await page.getByRole("tab", { name: "Sessions", exact: true }).click();
    await page.getByRole("list", { name: "Sessions", exact: true }).getByRole("button").first().click();

    const prompt = page.getByLabel("Prompt", { exact: true }), send = page.getByRole("button", { name: "Send", exact: true });
    const conversation = page.getByRole("list", { name: "Conversation", exact: true });
    await prompt.fill("generated tool from the phone"); await send.click();
    await expect(conversation).toContainText("The requested fixture operation is complete.");
    await mkdir(resolve(".moguri/artifacts"), { recursive: true });
    await page.screenshot({ path: resolve(".moguri/artifacts/phone-client.png") });

    await prompt.fill("generated command from the phone"); await send.click();
    await page.getByRole("region", { name: "Approval needed", exact: true }).getByRole("button", { name: "Allow once", exact: true }).click();
    await expect.poll(() => fixture.session().processes.length).toBe(1);
    await page.getByRole("button", { name: "Stop", exact: true }).click();
    expect((await fixture.terminal()).status).not.toBe("completed");

    const device = (await phone.status()).gateway.devices[0]!;
    expect([device.name, device.login]).toEqual(["Generated phone", LOGIN]);
    await phone.revoke(device.id);
    await expect(page.getByRole("heading", { name: "Pair this phone with Moguri", exact: true })).toBeVisible();
    expect(errors).toEqual([]);
  } finally { await browser?.close(); await serve?.close(); sdk.disconnect(); await fixture.close(); }
});
