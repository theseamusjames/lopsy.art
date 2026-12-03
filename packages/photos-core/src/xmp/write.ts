/**
 * Writes an XMP sidecar for an asset: rating, label, keywords, title and
 * caption in the standard namespaces (a set-aside photo is a reject,
 * rating -1, with its stars kept in ours); the basic edits as crs: develop
 * settings (crs-mapping.ts, the same approximate mapping read.ts uses); and
 * the full recipe in our namespace, masks included, which reads back
 * exactly. What other editors do not get is `SIDECAR_LEAVES_OUT`.
 */

import { isCameraProfileId } from '../library/camera-profiles';
import { recipeToPaths } from '../library/recipe';
import type { Recipe } from '../library/recipe';
import type { Asset, ColorLabel, Version } from '../library/types';
import { photoFacts, type PhotoFacts } from '../library/detail-defaults';
import { explicitDetailDefaults, recipeToCrs, type KelvinScale } from './crs-mapping';
import { NS } from './read';

const LABEL_NAMES: Readonly<Record<ColorLabel, string>> = {
  red: 'Red',
  yellow: 'Yellow',
  green: 'Green',
  blue: 'Blue',
  purple: 'Purple',
};

/** Escapes text for an attribute value or element content, dropping characters XML cannot hold. */
export function escapeXml(value: string): string {
  let out = '';
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0;
    if (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) continue;
    if (code === 0xfffe || code === 0xffff || (code >= 0xd800 && code <= 0xdfff)) continue;
    switch (ch) {
      case '&':
        out += '&amp;';
        break;
      case '<':
        out += '&lt;';
        break;
      case '>':
        out += '&gt;';
        break;
      case '"':
        out += '&quot;';
        break;
      case '\n':
        out += '&#10;';
        break;
      case '\r':
        out += '&#13;';
        break;
      case '\t':
        out += '&#9;';
        break;
      default:
        out += ch;
    }
  }
  return out;
}

/** What a sidecar does not give other editors, for the place that offers sidecars to say. */
export const SIDECAR_LEAVES_OUT =
  'Other editors read the stars, label, keywords, title, caption and the basic edits, approximately. Masks, and the edits they have no setting for, come back only in Photonamous.';

function crsSettings(
  recipe: Recipe,
  facts: PhotoFacts,
  fileOrientation: number,
  kelvinScale: KelvinScale | null | undefined,
  cameraProfileName: string | null | undefined,
): { attributes: string[]; elements: string[] } {
  const { attributes: out, elements } = recipeToCrs(recipe, facts, kelvinScale);
  // A camera profile the user added is written by its name, as other editors name theirs; ours goes back by the lpp: id.
  if (cameraProfileName && isCameraProfileId(recipe.profile.id)) out.push(`crs:CameraProfile="${escapeXml(cameraProfileName)}"`);
  const crop = recipe.framing.crop;
  // Our crop is of the squared-up picture under a perspective correction, which is not written: a plain crop would cut another part.
  const isSquared = recipe.framing.perspective.vertical !== 0 || recipe.framing.perspective.horizontal !== 0;
  // crs: crops are of the file as stored, ours of the photo upright: they agree only for a file stored upright, which is what read.ts takes back.
  const plain = recipe.framing.rotate === 0 && !recipe.framing.flipH && !recipe.framing.flipV && recipe.framing.angle === 0 && !isSquared;
  if (crop && plain && fileOrientation === 1) {
    out.push(
      `crs:HasCrop="True"`,
      `crs:CropLeft="${crop.x}"`,
      `crs:CropTop="${crop.y}"`,
      `crs:CropRight="${crop.x + crop.width}"`,
      `crs:CropBottom="${crop.y + crop.height}"`,
      `crs:CropAngle="0"`,
    );
  }
  if (out.length > 0 || elements.length > 0) {
    out.unshift('crs:HasSettings="True"', 'crs:ProcessVersion="11.0"');
    out.push(...explicitDetailDefaults(recipe, facts, out));
  }
  return { attributes: out, elements };
}

function altElement(qname: string, value: string): string {
  return `   <${qname}><rdf:Alt><rdf:li xml:lang="x-default">${escapeXml(value)}</rdf:li></rdf:Alt></${qname}>`;
}

/**
 * The sidecar text for `asset`, with `version`'s recipe (the primary version, usually).
 * `kelvinScale` is the photo's, to write a RAW file's custom white balance in Kelvin;
 * without it a RAW file's white balance is written As Shot.
 */
export function writeXmp(
  asset: Asset,
  version: Version | null,
  options: {
    readonly kelvinScale?: KelvinScale | null;
    /** The name of the camera profile the recipe names, when it is one the user added (`library/camera-profiles.ts`). */
    readonly cameraProfileName?: string | null;
  } = {},
): string {
  const attributes: string[] = ['rdf:about=""'];
  const children: string[] = [];
  attributes.push(`xmp:Rating="${asset.setAside ? -1 : asset.rating}"`);
  // A reject in xmp: has no stars: ours keeps them, so setting it aside and back loses nothing.
  if (asset.setAside) attributes.push('lpm:SetAside="True"', `lpm:Rating="${asset.rating}"`);
  if (asset.label) attributes.push(`xmp:Label="${LABEL_NAMES[asset.label]}"`);
  if (version) {
    // Sharpening and noise reduction as this photo has them; the lpp: leaves below keep an unset one unset.
    const crs = crsSettings(version.recipe, photoFacts(asset), asset.orientation, options.kelvinScale, options.cameraProfileName);
    attributes.push(...crs.attributes);
    children.push(...crs.elements);
    const paths = recipeToPaths(version.recipe);
    // Every leaf, masks included: ours reads back exactly (other editors have no form for our masks).
    for (const key of Object.keys(paths).sort()) attributes.push(`lpp:${key}="${escapeXml(JSON.stringify(paths[key]))}"`);
  }
  if (asset.keywords.length > 0) {
    children.push(
      '   <dc:subject><rdf:Bag>',
      ...asset.keywords.map((k) => `     <rdf:li>${escapeXml(k)}</rdf:li>`),
      '   </rdf:Bag></dc:subject>',
    );
  }
  if (asset.title) children.push(altElement('dc:title', asset.title));
  if (asset.caption) children.push(altElement('dc:description', asset.caption));
  const namespaces = [
    `xmlns:xmp="${NS.xmp}"`,
    `xmlns:dc="${NS.dc}"`,
    `xmlns:crs="${NS.crs}"`,
    `xmlns:lpp="${NS.lopsy}"`,
    `xmlns:lpm="${NS.marks}"`,
  ];
  return [
    '<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>',
    '<x:xmpmeta xmlns:x="adobe:ns:meta/" x:xmptk="Photonamous">',
    ` <rdf:RDF xmlns:rdf="${NS.rdf}">`,
    `  <rdf:Description ${[...namespaces, ...attributes].join('\n    ')}>`,
    ...children,
    '  </rdf:Description>',
    ' </rdf:RDF>',
    '</x:xmpmeta>',
    '<?xpacket end="w"?>',
    '',
  ].join('\n');
}
