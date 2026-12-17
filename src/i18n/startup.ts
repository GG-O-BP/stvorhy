import { watchLanguage } from './index.ts'

// This small entry can run while the larger UI dependencies are still in flight.
// Importing the same module from the app shares the initial request and listeners.
export const languageReady = watchLanguage()
