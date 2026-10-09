/** Where the backend answers. `VITE_BACKEND_URL` is for a backend somewhere else, such as a local one. */
export const backend =
  import.meta.env.VITE_BACKEND_URL ?? (import.meta.env.DEV ? 'http://localhost:3000' : 'https://api.ringnerede.com')
