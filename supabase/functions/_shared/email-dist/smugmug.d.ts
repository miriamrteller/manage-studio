/** One of the photographer's SmugMug galleries. */
export interface SmugMugAlbum {
    key: string;
    name: string;
    imageCount: number | null;
}
/** One gallery setting "Check gallery" looked at. `ok` false keeps the gallery locked. */
export interface GalleryCheckItem {
    code: 'watermark' | 'largest_size' | 'downloads' | 'photos' | 'preview_public' | 'original_hidden' | 'some_private';
    ok: boolean;
    /** What SmugMug reported, e.g. "Large" (never a URL). */
    value?: string;
    /** photos only: why none could be read. */
    detail?: 'empty' | 'videos_only' | 'unreadable';
}
//# sourceMappingURL=smugmug.d.ts.map