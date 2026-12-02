import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { createSign } from 'crypto';

/**
 * Firma de solicitudes de QZ Tray (impresión directa desde el frontend).
 *
 * QZ Tray exige que cada solicitud venga firmada con la llave privada del
 * certificado del sitio; así deja de pedir confirmación al usuario. La llave
 * vive solo en el backend.
 *
 * Variables de entorno (PEM, PEM con `\n` escapados, o PEM en base64):
 * - QZ_CERTIFICATE: certificado público (digital-certificate.txt / .crt)
 * - QZ_PRIVATE_KEY: llave privada (private-key.pem)
 */
@Injectable()
export class PrintService {
  /** Certificado público que el frontend entrega a QZ Tray. */
  getCertificate() {
    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Certificado de QZ Tray obtenido.',
      data: { certificate: this.leerPem('QZ_CERTIFICATE') },
    };
  }

  /** Firma (SHA512 con RSA, en base64) del texto que entrega QZ Tray. */
  sign(request: string) {
    const signer = createSign('RSA-SHA512');
    signer.update(request);
    const signature = signer.sign(this.leerPem('QZ_PRIVATE_KEY'), 'base64');
    return {
      serverResponseCode: 200,
      serverResponseMessage: 'Solicitud de QZ Tray firmada.',
      data: { signature },
    };
  }

  /** Lee un PEM de una variable de entorno, en cualquiera de los formatos aceptados. */
  leerPem(variable: string): string {
    const valor = process.env[variable]?.trim();
    if (!valor) {
      throw new ServiceUnavailableException(
        `La impresión firmada no está configurada: falta la variable ${variable}.`,
      );
    }
    if (valor.includes('-----BEGIN')) {
      return valor.replace(/\\n/g, '\n');
    }
    const decodificado = Buffer.from(valor, 'base64').toString('utf8').trim();
    if (!decodificado.includes('-----BEGIN')) {
      throw new ServiceUnavailableException(
        `La variable ${variable} no contiene un PEM válido (ni en texto ni en base64).`,
      );
    }
    return decodificado;
  }
}
