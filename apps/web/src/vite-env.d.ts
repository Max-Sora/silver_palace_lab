/// <reference types="vite/client" />

declare const __LOADOUT_RULES__: string
declare const __REVIEW_RULES__: string
declare const __SITE_BUILD_DATE__: string

declare module 'virtual:engine-worker-url' {
  const url: string
  export default url
}
