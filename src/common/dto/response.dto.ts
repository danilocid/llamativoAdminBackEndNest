/** Respuesta estándar de la API: `{ serverResponseCode, serverResponseMessage, data }` */
export class ResponseDto<T = unknown> {
  serverResponseCode: number;
  serverResponseMessage: string;
  data: T;
}
