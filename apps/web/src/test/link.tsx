import type { LinkProps } from 'next/link';
import type { ComponentProps } from 'react';

import { routerInstance } from './router';

type TestLinkProps = Omit<ComponentProps<'a'>, 'href'> &
  Pick<LinkProps, 'onNavigate'> & { href: string };

/**
 * `next/link` as pages get it. Outside of Next's build the import gives the link of the Pages
 * Router, which does nothing on a click when there is no such router.
 */
export default function TestLink({ href, onNavigate, onClick, ...props }: TestLinkProps) {
  return (
    <a
      {...props}
      href={href}
      onClick={(event) => {
        onClick?.(event);
        if (event.defaultPrevented) return;
        event.preventDefault();
        let isPrevented = false;
        onNavigate?.({ preventDefault: () => (isPrevented = true) });
        if (!isPrevented) routerInstance.push(href);
      }}
    />
  );
}
