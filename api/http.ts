export interface ApiRequest { query: Record<string, string | string[] | undefined> }
export interface ApiResponse {
  setHeader(name: string, value: string): void;
  status(code: number): ApiResponse;
  json(value: unknown): ApiResponse;
}
export type ApiHandler = (request: ApiRequest, response: ApiResponse) => Promise<ApiResponse>;
