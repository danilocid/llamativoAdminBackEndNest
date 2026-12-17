import { Injectable } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { UsuarioJwt } from 'src/common/types/usuario-jwt';

/** Secreto con que se firman los JWT; sin él no se puede validar ninguno */
const secretoJwt = (): string => {
  const secreto = process.env.JWT_SECRET;
  if (!secreto) {
    throw new Error('Falta la variable de entorno JWT_SECRET.');
  }
  return secreto;
};

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor() {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: secretoJwt(),
    });
  }

  async validate(payload: UsuarioJwt): Promise<UsuarioJwt> {
    return { id: payload.id, name: payload.name, email: payload.email };
  }
}
