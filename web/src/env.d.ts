/// <reference types="vite/client" />
interface ImportMetaEnv {
  readonly VITE_API_BASE?: string;
  readonly VITE_GOOGLE_CLIENT_ID?: string;
  /** Local development only: replaces Google sign-in with a mock login against the mock API. */
  readonly VITE_MOCK_AUTH?: string;
}
