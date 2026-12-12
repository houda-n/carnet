export type Visibility = 'public' | 'private';

export type ApiVersion = 'v1' | 'v2';

export interface JourneyInput {
  title: string;
  summary: string;
  visibility: Visibility;
  coverImage?: string | null;
  tags: string[];
}

export type JourneyPatch = Partial<JourneyInput>;

export interface JourneyFilters {
  authorId?: number;
  visibility?: Visibility;
  q?: string;
  sort: 'date' | 'steps' | 'comments';
  order: 'asc' | 'desc';
  limit: number;
  offset: number;
}

export interface JourneyRow {
  id: number;
  author_id: number;
  title: string;
  summary: string;
  visibility: Visibility;
  cover_image: string | null;
  tags: string[];
  created_at: Date;
  updated_at: Date;
  name: string;
  step_count: string;
  comment_count: string;
}

export interface StepRow {
  id: number;
  journey_id: number;
  title: string;
  description: string;
  photo_url: string;
  latitude: number | null;
  longitude: number | null;
  position: number;
  created_at: Date;
}

export interface CommentRow {
  id: number;
  author_id: number;
  name: string;
  content: string;
  created_at: Date;
}