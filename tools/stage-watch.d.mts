import type { IncomingMessage, ServerResponse } from 'node:http'
export function stageWatch(request: IncomingMessage, response: ServerResponse): void
export function rerouted(event: string): boolean
