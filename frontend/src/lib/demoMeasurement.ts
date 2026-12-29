// Server-only gate. A copied analytics configuration must never enable tracking
// in a family record or on an ordinary self-hosted installation.
export function publicDemoMeasurement() {
  const { DEMO_MODE, HOSTED_SETUP, NEXTAUTH_URL, UMAMI_URL, UMAMI_WEBSITE_ID } = process.env;
  return DEMO_MODE === "true" && HOSTED_SETUP !== "true" &&
    NEXTAUTH_URL === "https://demo.openavisio.org" && UMAMI_URL && UMAMI_WEBSITE_ID
    ? { url: UMAMI_URL, id: UMAMI_WEBSITE_ID } : null;
}
