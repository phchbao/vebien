import { useEffect, useState } from 'react';
import { loadPicture } from '../storage/db';

/** Object URLs of stored pictures, released when no longer needed. */
export function usePictureUrls(pictureIds: string[]): Map<string, string> {
  const key = [...new Set(pictureIds)].sort().join(',');
  const [urls, setUrls] = useState(new Map<string, string>());
  useEffect(() => {
    let current = true;
    const created: string[] = [];
    Promise.all(key.split(',').filter(Boolean).map(async (id) => [id, await loadPicture(id)] as const)).then((pictures) => {
      if (!current) return;
      setUrls(new Map(pictures.flatMap(([id, picture]) => {
        if (!picture) return [];
        const url = URL.createObjectURL(picture.blob);
        created.push(url);
        return [[id, url] as const];
      })));
    }, () => undefined);
    return () => {
      current = false;
      created.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [key]);
  return urls;
}
