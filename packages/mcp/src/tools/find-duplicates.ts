/**
 * find_duplicates (DRAFT): group near-duplicate photos among the ones given.
 *
 * Compares the given photos with each other only (POST /v2/duplicates).
 * Returns groups and Hamming distances; hashes are never returned or stored.
 * No face matching.
 */
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { PhototologyClient } from '@phototology/sdk';
import { renderToolError, sandboxRefusal } from './errors';
import { readLocalImage, resolvePath, validateBase64, LocalImageError } from '../lib/local-image';

const FindDuplicatesInputSchema = {
  imagePaths: z.array(z.string()).max(200).optional()
    .describe('Absolute or ~/ local paths on the machine running the MCP server. Labels in the result are these paths.'),
  imageUrls: z.array(z.string().url()).max(200).optional()
    .describe('Publicly fetchable image URLs. Labels in the result are these URLs.'),
  imagesBase64: z.array(z.string()).max(200).optional()
    .describe('Base64 image bytes (no data: prefix). Labelled base64:0, base64:1, ...'),
  maxDistance: z.number().int().min(0).max(20).optional()
    .describe('Max differing bits (of 64) for pHash and dHash. Default 10. Lower is stricter.'),
};

interface Args {
  imagePaths?: string[];
  imageUrls?: string[];
  imagesBase64?: string[];
  maxDistance?: number;
}

export function registerFindDuplicates(server: McpServer, client: PhototologyClient): void {
  const s = server as any;
  s.registerTool(
    'find_duplicates',
    {
      title: 'Find near-duplicate photos',
      description: [
        'Group near-duplicates (re-scans, re-encodes, resized or lightly cropped copies) among 2 to 200 photos you pass. The photos are compared with each other only, never with the registry or other accounts. Use this when a user wants to clean up a folder or a scan batch before analyzing it, so credits are not spent twice on the same picture. Cost: free in this draft (pricing not final).',
        '',
        'Returns `{ groups: [{ members, pairs: [{ a, b, exact, pHashDistance, dHashDistance }] }], imagesProcessed, imagesFailed }`. Members are your paths or URLs. Distances are differing bits of 64; `exact` means byte-identical. Hashes are not returned or stored. It does not match faces or group different shots of one scene.',
      ].join('\n'),
      inputSchema: FindDuplicatesInputSchema,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async ({ imagePaths = [], imageUrls = [], imagesBase64 = [], maxDistance }: Args) => {
      const refusal = await sandboxRefusal();
      if (refusal) return refusal;
      try {
        if (imagePaths.length + imageUrls.length + imagesBase64.length < 2) {
          throw new LocalImageError('UNSUPPORTED_FORMAT', 'find_duplicates needs at least 2 photos (imagePaths, imageUrls and/or imagesBase64).');
        }
        // URLs go first on the wire; local files and base64 go as base64.
        const local = imagePaths.map((p) => readLocalImage(resolvePath(p)).bytes.toString('base64'));
        imagesBase64.forEach((b) => validateBase64(b));
        const ids = [...imageUrls, ...imagePaths, ...imagesBase64.map((_, i) => `base64:${i}`)];
        const res = await client.findDuplicates({
          ...(imageUrls.length ? { images: imageUrls } : {}),
          ...(local.length + imagesBase64.length ? { imagesBase64: [...local, ...imagesBase64] } : {}),
          ids,
          ...(maxDistance !== undefined ? { pHashMaxDistance: maxDistance, dHashMaxDistance: maxDistance } : {}),
        });
        const envelope = { groups: res.groups, imagesProcessed: res.imagesProcessed, imagesFailed: res.imagesFailed };
        return { content: [{ type: 'text' as const, text: JSON.stringify(envelope, null, 2) }], structuredContent: envelope };
      } catch (err) {
        return renderToolError(err);
      }
    },
  );
}
