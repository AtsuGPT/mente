import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";

/**
 * Cifra da cópia que sai do PC (OneDrive). O banco tem dados pessoais (LGPD): fora do PC ele só existe cifrado.
 *
 * AES-256-GCM: além de esconder o conteúdo, o GCM "assina" o arquivo (a etiqueta de 16 bytes). Um arquivo corrompido
 * no caminho, ou aberto com a chave errada, falha na hora em vez de virar um banco estragado em silêncio.
 * Comprime antes de cifrar (dado cifrado não comprime).
 *
 * Formato: "MMBK1" | iv (12 bytes) | etiqueta (16 bytes) | dados.
 */
const MAGICA = Buffer.from("MMBK1");

export function chaveDe(base64: string): Buffer {
  const chave = Buffer.from(base64, "base64");
  if (chave.length !== 32) throw new Error("a chave precisa ter 32 bytes em base64");
  return chave;
}

export const novaChave = () => randomBytes(32).toString("base64");

export function cifrar(dados: Buffer, chave: Buffer): Buffer {
  const iv = randomBytes(12);
  const cifra = createCipheriv("aes-256-gcm", chave, iv);
  const corpo = Buffer.concat([cifra.update(gzipSync(dados)), cifra.final()]);
  return Buffer.concat([MAGICA, iv, cifra.getAuthTag(), corpo]);
}

export function decifrar(arquivo: Buffer, chave: Buffer): Buffer {
  if (!arquivo.subarray(0, MAGICA.length).equals(MAGICA)) throw new Error("não é um backup cifrado do Minha Mente");
  const iv = arquivo.subarray(5, 17);
  const etiqueta = arquivo.subarray(17, 33);
  const decifra = createDecipheriv("aes-256-gcm", chave, iv);
  decifra.setAuthTag(etiqueta);
  return gunzipSync(Buffer.concat([decifra.update(arquivo.subarray(33)), decifra.final()]));
}

export const sha256 = (dados: Buffer) => createHash("sha256").update(dados).digest("hex");
export const sha256Arquivo = (caminho: string) => sha256(readFileSync(caminho));
