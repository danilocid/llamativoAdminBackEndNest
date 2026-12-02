import { ServiceUnavailableException } from '@nestjs/common';
import { createVerify, generateKeyPairSync } from 'crypto';
import { PrintService } from './print.service';

describe('PrintService', () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  const original = { ...process.env };
  let service: PrintService;

  beforeEach(() => {
    service = new PrintService();
  });

  afterEach(() => {
    process.env = { ...original };
  });

  const verificar = (texto: string, firma: string) =>
    createVerify('RSA-SHA512').update(texto).verify(publicKey, firma, 'base64');

  it('firma con SHA512/RSA usando la llave en PEM', () => {
    process.env.QZ_PRIVATE_KEY = privateKey;
    const { data } = service.sign('abc123');
    expect(verificar('abc123', data.signature)).toBe(true);
  });

  it('acepta la llave en base64 y con \n escapados', () => {
    process.env.QZ_PRIVATE_KEY = Buffer.from(privateKey).toString('base64');
    expect(verificar('x', service.sign('x').data.signature)).toBe(true);

    process.env.QZ_PRIVATE_KEY = privateKey.replace(/\n/g, '\n');
    expect(verificar('y', service.sign('y').data.signature)).toBe(true);
  });

  it('devuelve el certificado configurado', () => {
    process.env.QZ_CERTIFICATE = publicKey;
    expect(service.getCertificate().data.certificate).toBe(publicKey.trim());
  });

  it('responde 503 si falta la configuración o no es un PEM', () => {
    delete process.env.QZ_CERTIFICATE;
    expect(() => service.getCertificate()).toThrow(ServiceUnavailableException);

    process.env.QZ_PRIVATE_KEY = 'no-es-un-pem';
    expect(() => service.sign('x')).toThrow(ServiceUnavailableException);
  });
});
