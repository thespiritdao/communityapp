'use client';

import type React from 'react';
import { useEffect, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { MAX_TAGS, normalizeTags } from '../lib/publicEvents';

interface EventReachFieldsProps {
  tags: string[];
  isPublic: boolean;
  onTagsChange: (tags: string[]) => void;
  onPublicChange: (isPublic: boolean) => void;
}

/**
 * Tags and the "list on the public website" choice, shared by the create and
 * edit forms.
 */
export const EventReachFields: React.FC<EventReachFieldsProps> = ({
  tags,
  isPublic,
  onTagsChange,
  onPublicChange,
}) => {
  const [text, setText] = useState(tags.join(', '));

  // Pick up tags that arrive after first render (the edit form loads its event
  // asynchronously) without fighting what the organiser is typing.
  const tagsKey = tags.join(',');
  // biome-ignore lint/correctness/useExhaustiveDependencies: resync only when the saved tags change
  useEffect(() => {
    if (normalizeTags(text).join(',') !== tagsKey) { setText(tags.join(', ')); }
  }, [tagsKey]);

  return (
    <div className="space-y-4">
      <div>
        <Label htmlFor="event-tags">Tags</Label>
        <Input
          id="event-tags"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            onTagsChange(normalizeTags(e.target.value));
          }}
          placeholder="e.g. philosophy, workshop, online"
        />
        <p className='mt-1 text-gray-500 text-xs'>
          Up to {MAX_TAGS}, separated by commas. Tags help members find events like this one.
        </p>
      </div>

      <label htmlFor="event-is-public" className='flex cursor-pointer items-start gap-3'>
        <input
          id="event-is-public"
          type="checkbox"
          className="mt-1 h-4 w-4"
          checked={isPublic}
          onChange={(e) => onPublicChange(e.target.checked)}
        />
        <span>
          <span className='block font-medium text-gray-900 text-sm'>List on the public website</span>
          <span className='block text-gray-500 text-xs'>
            Shows the title, description, time, location, image and tags to anyone, without logging in.
            Registration still happens in the app. Leave unticked to keep this event visible to members only.
          </span>
        </span>
      </label>
    </div>
  );
};
