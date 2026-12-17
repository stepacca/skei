import React, { useState, useEffect } from 'react';
import { getTwemojiSvgUrl, isFlagEmoji, needsFlagImageFallback, stripLoneSurrogates } from '../utils/emoji';

interface EmojiGlyphProps {
  emoji?: string | null;
  fallback?: string;
  className?: string;
  imgClassName?: string;
  label?: string;
}

export const EmojiGlyph: React.FC<EmojiGlyphProps> = ({
  emoji,
  fallback = '',
  className = '',
  imgClassName = '',
  label,
}) => {
  const raw = typeof emoji === 'string' && emoji.trim() ? stripLoneSurrogates(emoji).trim() : fallback;
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [raw]);

  if (!raw) return null;

  const useFlagFallback = !imgFailed && isFlagEmoji(raw) && needsFlagImageFallback(raw);
  const svgUrl = useFlagFallback ? getTwemojiSvgUrl(raw) : null;

  if (svgUrl) {
    return (
      <img
        src={svgUrl}
        alt={label || raw}
        draggable={false}
        decoding="async"
        onError={() => setImgFailed(true)}
        className={`inline-block w-[1.12em] h-[1.12em] align-[-0.18em] select-none shrink-0 object-contain ${imgClassName} ${className}`.trim()}
      />
    );
  }

  return (
    <span
      className={`font-emoji inline-flex items-center justify-center leading-none select-none ${className}`.trim()}
      aria-label={label}
    >
      {raw}
    </span>
  );
};
