import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { UserAvatar } from './user-avatar';

describe('UserAvatar', () => {
  it('shows the picture with a name for assistive technology', () => {
    render(<UserAvatar user={{ name: 'Maya Chen', image: '/mock/a.svg' }} size={32} />);

    const picture = screen.getByRole('img', { name: "Maya Chen's profile picture" });
    expect(picture.tagName).toBe('IMG');
    expect(picture).toHaveAttribute('src', '/mock/a.svg');
  });

  it('shows a placeholder with the same name when the user has no picture', () => {
    render(<UserAvatar user={{ name: 'Maya Chen', image: null }} size={32} />);

    const placeholder = screen.getByRole('img', { name: "Maya Chen's profile picture" });
    expect(placeholder.tagName).not.toBe('IMG');
    expect(placeholder).toHaveStyle({ width: '32px', height: '32px' });
  });
});
