// Type-safe message keys with next-intl v4: `fi.json` is the source of truth.
import type messages from "@/languages/fi.json";

declare module "next-intl" {
  interface AppConfig {
    Messages: typeof messages;
  }
}
