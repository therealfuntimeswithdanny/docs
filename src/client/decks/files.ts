// The files AT Deck opens. Kept apart from the import itself, which only loads
// when it's needed.
export const DECK_IMPORT_ACCEPT = '.pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation';
export const isDeckImportable = (file: File) => /\.pptx$/i.test(file.name);
