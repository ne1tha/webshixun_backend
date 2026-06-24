export type ApiEnvelope<T> = {
  data: T;
  requestId?: string;
  message?: string;
};
