// 화면에 보여 줄 때만 작은 사진 주소로 바꾼다. 내려받기는 원래 주소(file_url)를 그대로 쓸 것
// - 드라이브 사진(/api/drive-file): 서버가 구글의 축소판을 보낸다
// - 갤러리(class-gallery) 사진: 배포 환경에서 Vercel 이미지 최적화를 거친다 (vercel.json images 설정)
import type { SyntheticEvent } from 'react';

export type ImageSize = 640 | 1600;

const GALLERY_PATH = '/storage/v1/object/public/class-gallery/';

export function displayImageUrl(url: string, width: ImageSize, optimize: boolean = import.meta.env.PROD): string {
  if (url.startsWith('/api/drive-file?')) return `${url}&w=${width}`;
  if (optimize && url.startsWith('https://') && url.includes(`.supabase.co${GALLERY_PATH}`)) {
    return `/_vercel/image?url=${encodeURIComponent(url)}&w=${width}&q=75`;
  }
  return url;
}

// <img {...displayImage(url, 640)} /> — 작은 사진을 못 받으면(무료 한도 초과 등) 원본으로 한 번 바꿔 보여 준다
export function displayImage(url: string, width: ImageSize) {
  const src = displayImageUrl(url, width);
  return {
    src,
    onError: (e: SyntheticEvent<HTMLImageElement>) => {
      const img = e.currentTarget;
      if (src !== url && img.dataset.fallback !== url) {
        img.dataset.fallback = url;
        img.src = url;
      }
    },
  };
}
