/** The open vault note as the editor holds it right now.
 *
 *  This lives outside React state on purpose. Saves and file-watcher reloads
 *  finish at arbitrary moments, and a value captured at the last render can be
 *  a keystroke behind, which is exactly the gap that loses typing. Everything
 *  that decides whether text is safe to replace asks this object instead. */
export class NoteBuffer {
  private currentFilename: string | null = null
  private currentText = ""
  private isDirty = false
  private currentRevision = 0
  /** Body of our most recent write per note, to recognise its echo. */
  private readonly ownWrites = new Map<string, string>()

  get filename(): string | null {
    return this.currentFilename
  }

  get text(): string {
    return this.currentText
  }

  /** True while the text has changes that are not on disk yet. */
  get dirty(): boolean {
    return this.isDirty
  }

  /** Changes whenever the note, its text or its saved state does. Compare it
   *  across an await to learn whether anything happened in between. */
  get revision(): number {
    return this.currentRevision
  }

  /** Replaces the buffer with a body that was just read from disk. */
  load(filename: string, body: string): void {
    this.currentFilename = filename
    this.currentText = body
    this.isDirty = false
    this.currentRevision++
  }

  /** Records what the writer just typed. */
  edit(text: string): void {
    this.currentText = text
    this.isDirty = true
    this.currentRevision++
  }

  /** Follows the open note to its new filename. */
  rename(filename: string): void {
    this.currentFilename = filename
    this.currentRevision++
  }

  close(): void {
    this.currentFilename = null
    this.currentText = ""
    this.isDirty = false
    this.currentRevision++
  }

  /** Call just before writing, so the echo is known however early it lands. */
  beginWrite(filename: string, body: string): void {
    this.ownWrites.set(filename, body)
  }

  /** Call once the write lands. The buffer only becomes clean if what was
   *  written is still the latest text; anything typed since stays unsaved. */
  finishWrite(filename: string, body: string): void {
    if (filename === this.currentFilename && body === this.currentText) {
      this.isDirty = false
    }
    this.currentRevision++
  }

  /** Whether `body` on disk is simply our own last write to `filename`. */
  isOwnWrite(filename: string, body: string): boolean {
    return this.ownWrites.get(filename) === body
  }

  /** Someone else changed the note, so our last write no longer describes it. */
  forgetWrite(filename: string): void {
    this.ownWrites.delete(filename)
  }
}
