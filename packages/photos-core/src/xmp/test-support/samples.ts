/** Hand-written sidecars in the shapes other editors write. */

/**
 * A sidecar whose own description is followed by one nested in a
 * property, as an editor writes a look or a history step: the nested one's
 * rating, label, keywords and settings are the look's, not the photo's.
 */
export const NESTED_DESCRIPTION_XMP = `<x:xmpmeta xmlns:x="adobe:ns:meta/" x:xmptk="XMP Core 7.0">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about=""
    xmlns:xmp="http://ns.adobe.com/xap/1.0/"
    xmlns:dc="http://purl.org/dc/elements/1.1/"
    xmlns:crs="http://ns.adobe.com/camera-raw-settings/1.0/"
   xmp:Rating="2"
   xmp:Label="Blue"
   crs:Exposure2012="+0.30">
   <crs:Look>
    <rdf:Description
     crs:Name="Example Look"
     crs:Amount="1"
     xmp:Rating="5"
     xmp:Label="Red"
     crs:Exposure2012="-2.00">
     <dc:subject><rdf:Bag><rdf:li>look keyword</rdf:li></rdf:Bag></dc:subject>
    </rdf:Description>
   </crs:Look>
   <dc:subject><rdf:Bag><rdf:li>Paris</rdf:li><rdf:li>paris</rdf:li></rdf:Bag></dc:subject>
   <dc:title><rdf:Alt><rdf:li xml:lang="x-default">  Two spaces each side  </rdf:li></rdf:Alt></dc:title>
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>`;

export const OTHER_EDITOR_XMP = `<x:xmpmeta xmlns:x="adobe:ns:meta/" x:xmptk="XMP Core 7.0">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about=""
    xmlns:xmp="http://ns.adobe.com/xap/1.0/"
    xmlns:tiff="http://ns.adobe.com/tiff/1.0/"
    xmlns:exif="http://ns.adobe.com/exif/1.0/"
    xmlns:dc="http://purl.org/dc/elements/1.1/"
    xmlns:crs="http://ns.adobe.com/camera-raw-settings/1.0/"
   xmp:Rating="4"
   xmp:Label="Green"
   xmp:CreatorTool="Example Editor 1.0"
   tiff:Orientation="6"
   crs:Version="16.0"
   crs:ProcessVersion="11.0"
   crs:WhiteBalance="Custom"
   crs:Temperature="5600"
   crs:Tint="+8"
   crs:Exposure2012="+0.65"
   crs:Contrast2012="+12"
   crs:Highlights2012="-48"
   crs:Shadows2012="+35"
   crs:Whites2012="+5"
   crs:Blacks2012="-10"
   crs:Vibrance="+15"
   crs:Saturation="-5"
   crs:HasCrop="False"
   crs:HasSettings="True">
   <dc:title>
    <rdf:Alt>
     <rdf:li xml:lang="x-default">Harbour at dusk</rdf:li>
    </rdf:Alt>
   </dc:title>
   <dc:description>
    <rdf:Alt>
     <rdf:li xml:lang="en-GB">British caption</rdf:li>
     <rdf:li xml:lang="x-default">Boats &amp; lights, Boulogne</rdf:li>
    </rdf:Alt>
   </dc:description>
   <dc:subject>
    <rdf:Bag>
     <rdf:li>harbour</rdf:li>
     <rdf:li>France</rdf:li>
     <rdf:li>Boats</rdf:li>
    </rdf:Bag>
   </dc:subject>
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>
`;

/** Rejected, with a plain crop, prefixes that differ from the usual ones. */
export const REJECTED_CROPPED_XMP = `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about="" xmlns:a="http://ns.adobe.com/xap/1.0/" xmlns:cr="http://ns.adobe.com/camera-raw-settings/1.0/">
   <a:Rating>-1</a:Rating>
   <a:Label>Second pick</a:Label>
   <cr:HasCrop>True</cr:HasCrop>
   <cr:CropTop>0.1</cr:CropTop>
   <cr:CropLeft>0.2</cr:CropLeft>
   <cr:CropBottom>0.9</cr:CropBottom>
   <cr:CropRight>0.7</cr:CropRight>
   <cr:CropAngle>0</cr:CropAngle>
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;
