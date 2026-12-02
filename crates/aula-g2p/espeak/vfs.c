// The data files of eSpeak NG, in memory: the English voice and dictionary of the pinned build
// (data/, see build.sh). fopen gives a read-only memory stream (fmemopen); stat and the directory
// calls see the folders of these paths. No other file exists.

#include <errno.h>
#include <stdlib.h>
#include <string.h>

#include "vfs.h"

#undef fopen
#undef stat
#undef opendir
#undef readdir
#undef closedir

#define ROOT "/espeak-ng-data"

static const unsigned char phontab[] = {
#embed "data/phontab"
};
static const unsigned char phonindex[] = {
#embed "data/phonindex"
};
static const unsigned char phondata[] = {
#embed "data/phondata"
};
static const unsigned char intonations[] = {
#embed "data/intonations"
};
static const unsigned char en_dict[] = {
#embed "data/en_dict"
};
static const unsigned char lang_gmw_en[] = {
#embed "data/lang/gmw/en"
};

struct file {
  const char *path;
  const unsigned char *data;
  size_t size;
};

#define FILE_OF(name, bytes) {ROOT "/" name, bytes, sizeof(bytes)}
static const struct file files[] = {
    FILE_OF("phontab", phontab),         FILE_OF("phonindex", phonindex),
    FILE_OF("phondata", phondata),       FILE_OF("intonations", intonations),
    FILE_OF("en_dict", en_dict),         FILE_OF("lang/gmw/en", lang_gmw_en),
};
#define FILE_COUNT (sizeof(files) / sizeof(files[0]))

static const struct file *find(const char *path) {
  for (size_t i = 0; i < FILE_COUNT; i++)
    if (strcmp(files[i].path, path) == 0) return &files[i];
  return NULL;
}

// True when `path` is a folder: a proper prefix of a file path, up to a '/'.
static int is_folder(const char *path) {
  size_t n = strlen(path);
  while (n > 1 && path[n - 1] == '/') n--;
  for (size_t i = 0; i < FILE_COUNT; i++)
    if (strncmp(files[i].path, path, n) == 0 && files[i].path[n] == '/') return 1;
  return 0;
}

FILE *aula_fopen(const char *path, const char *mode) {
  const struct file *f = find(path);
  if (f == NULL || strchr(mode, 'w') != NULL || strchr(mode, 'a') != NULL || strchr(mode, '+') != NULL) {
    errno = ENOENT;
    return NULL;
  }
  return fmemopen((void *)f->data, f->size, "rb");
}

int aula_stat(const char *path, struct stat *st) {
  memset(st, 0, sizeof(*st));
  const struct file *f = find(path);
  if (f != NULL) {
    st->st_mode = S_IFREG | 0444;
    st->st_size = (off_t)f->size;
    return 0;
  }
  if (is_folder(path)) {
    st->st_mode = S_IFDIR | 0555;
    return 0;
  }
  errno = ENOENT;
  return -1;
}

// A folder listing: the names of its entries, each once, in the order of `files`.
struct listing {
  size_t count, next;
  char names[FILE_COUNT][64];
  struct dirent *entry;
};

DIR *aula_opendir(const char *path) {
  if (!is_folder(path)) {
    errno = ENOENT;
    return NULL;
  }
  struct listing *l = calloc(1, sizeof(struct listing));
  if (l == NULL) return NULL;
  l->entry = calloc(1, sizeof(struct dirent) + 64);
  size_t n = strlen(path);
  while (n > 1 && path[n - 1] == '/') n--;
  for (size_t i = 0; i < FILE_COUNT; i++) {
    const char *p = files[i].path;
    if (strncmp(p, path, n) != 0 || p[n] != '/') continue;
    const char *start = p + n + 1;
    const char *end = strchr(start, '/');
    size_t len = end ? (size_t)(end - start) : strlen(start);
    if (len >= 64) continue;
    int seen = 0;
    for (size_t j = 0; j < l->count; j++)
      if (strlen(l->names[j]) == len && strncmp(l->names[j], start, len) == 0) seen = 1;
    if (seen) continue;
    memcpy(l->names[l->count], start, len);
    l->names[l->count][len] = 0;
    l->count++;
  }
  return (DIR *)l;
}

struct dirent *aula_readdir(DIR *dir) {
  struct listing *l = (struct listing *)dir;
  if (l->next >= l->count) return NULL;
  strcpy(l->entry->d_name, l->names[l->next++]);
  return l->entry;
}

// wasi-libc has no tmpnam; only sound icons (synthesis) use it.
char *tmpnam(char *s) {
  (void)s;
  return NULL;
}

int aula_closedir(DIR *dir) {
  struct listing *l = (struct listing *)dir;
  free(l->entry);
  free(l);
  return 0;
}
