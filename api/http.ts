export interface ApiRequest {
  method?: string;
  url?: string;
  headers?: Record<string, string | string[] | undefined>;
  socket?: { remoteAddress?: string };
  query: Record<string, string | string[] | undefined>;
}

export interface ApiResponse {
  setHeader(name: string, value: string | string[]): void;
  status(code: number): ApiResponse;
  json(value: unknown): ApiResponse;
  end?(chunk?: unknown): ApiResponse | void;
}

export type ApiHandler = (request: ApiRequest, response: ApiResponse) => Promise<ApiResponse | void>;
