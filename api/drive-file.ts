// 구글 드라이브 이미지 파일을 서버가 대신 받아와 스트리밍하는 프록시
// <img src>는 Authorization 헤더를 못 실으므로, 서명된 단기 URL(id/exp/sig)로 접근 제어
// 폴더를 "링크가 있는 모든 사용자에게 공개"하지 않고도 이미지를 화면에 표시하기 위함

import heicConvert from 'heic-convert';
import { getServiceAccountAccessToken } from './_lib/googleServiceAccount.js';
import { DRIVE_URL_WINDOW, verifySignedDriveFileParams } from './_lib/mediaSignature.js';

// 화면용 축소판 크기 (이 둘만 허용)
const THUMB_WIDTHS = ['640', '1600'];

// 구글이 만들어 둔 축소판(JPEG). 없거나 실패하면 null → 원본을 보낸다
async function fetchThumbnail(fileId: string, width: string, accessToken: string): Promise<Response | null> {
  const headers = { Authorization: `Bearer ${accessToken}` };
  try {
    const meta = await fetch(
      `https://www.googleapis.com/drive/v3/files/${fileId}?fields=thumbnailLink&supportsAllDrives=true`,
      { headers }
    );
    if (!meta.ok) return null;
    const { thumbnailLink } = await meta.json() as { thumbnailLink?: string };
    if (!thumbnailLink || !/=s\d+$/.test(thumbnailLink)) return null;
    const thumb = await fetch(thumbnailLink.replace(/=s\d+$/, `=s${width}`), { headers });
    if (!thumb.ok || !thumb.headers.get('content-type')?.startsWith('image/')) return null;
    return thumb;
  } catch {
    return null;
  }
}

export default async function handler(req: any, res: any) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const fileId = typeof req.query.id === 'string' ? req.query.id : '';
  const exp = Number(req.query.exp);
  const sig = typeof req.query.sig === 'string' ? req.query.sig : '';
  const width = typeof req.query.w === 'string' && THUMB_WIDTHS.includes(req.query.w) ? req.query.w : '';

  if (!fileId || !/^[a-zA-Z0-9_-]+$/.test(fileId) || !exp || !sig) {
    return res.status(400).json({ error: 'Invalid request' });
  }

  if (!verifySignedDriveFileParams(fileId, exp, sig)) {
    return res.status(403).json({ error: 'URL이 만료되었거나 유효하지 않습니다.' });
  }

  let accessToken: string;
  try {
    accessToken = await getServiceAccountAccessToken();
  } catch (err) {
    console.error('[api/drive-file] service account auth failed:', err);
    return res.status(502).json({ error: 'Google 서비스 계정 인증에 실패했습니다.' });
  }

  const cacheControl = `private, max-age=${DRIVE_URL_WINDOW}`;

  try {
    const thumb = width ? await fetchThumbnail(fileId, width, accessToken) : null;
    if (thumb) {
      res.setHeader('Cache-Control', cacheControl);
      res.setHeader('Content-Type', thumb.headers.get('content-type')!);
      res.end(Buffer.from(await thumb.arrayBuffer()));
      return;
    }

    const driveRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );

    if (!driveRes.ok || !driveRes.body) {
      return res.status(404).json({ error: '파일을 가져올 수 없습니다.' });
    }

    const contentType = driveRes.headers.get('content-type') ?? 'application/octet-stream';
    res.setHeader('Cache-Control', cacheControl);

    // 브라우저가 <img>로 직접 디코딩하지 못하는 HEIC/HEIF(아이폰 사진 기본 형식)는
    // 서버에서 JPEG로 변환해 전달한다 (업로드 경로는 heic2any로 클라이언트에서 이미 변환됨)
    const isHeic = /^image\/hei[cf]/i.test(contentType);
    if (isHeic) {
      const inputBuffer = Buffer.from(await driveRes.arrayBuffer());
      const outputBuffer = await heicConvert({ buffer: inputBuffer, format: 'JPEG', quality: 0.9 });
      res.setHeader('Content-Type', 'image/jpeg');
      res.end(Buffer.from(outputBuffer));
      return;
    }

    res.setHeader('Content-Type', contentType);
    const reader = driveRes.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      res.write(Buffer.from(value));
    }
    res.end();
  } catch (err) {
    console.error('[api/drive-file] proxy failed:', err);
    if (!res.headersSent) {
      res.status(502).json({ error: '이미지를 불러오지 못했습니다.' });
    } else {
      res.end();
    }
  }
}
