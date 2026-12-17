import { Request } from 'express';

/** Datos del usuario que JwtStrategy deja en `req.user` (salen del token) */
export interface UsuarioJwt {
  id: number;
  name: string;
  email: string;
}

/** Petición que pasó por JwtAuthGuard */
export type RequestConUsuario = Request & { user?: UsuarioJwt };
