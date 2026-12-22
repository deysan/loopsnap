import { getImageProps } from 'next/image';

const MAX_WAIT_MS = 3_000;

/**
 * Loads a picture in the size `UserAvatar` will ask for, so that swapping it in does not leave an
 * empty circle while the optimiser works. Only a nicety: it never rejects, and it gives up after
 * a few seconds.
 */
export async function preloadAvatar(src: string, size: number): Promise<void> {
  const { props } = getImageProps({ src, alt: '', width: size, height: size });
  const image = new Image();
  if (props.srcSet) image.srcset = props.srcSet;
  image.src = props.src;

  const loaded = new Promise<void>((resolve) => {
    image.onload = image.onerror = () => resolve();
  });
  const tooLong = new Promise<void>((resolve) => setTimeout(resolve, MAX_WAIT_MS));
  await Promise.race([loaded, tooLong]);
}
