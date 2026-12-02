// Included before every eSpeak NG source file (clang -include): eSpeak NG reads its data files
// from memory (vfs.c), not from a file system, so the component works in a browser too.
#ifndef AULA_VFS_H
#define AULA_VFS_H

#include <dirent.h>
#include <stdio.h>
#include <sys/stat.h>
#include <ctype.h>
#include <wchar.h>
#include <wctype.h>

// The character classes of eSpeak NG's own Unicode tables (ucd-tools), as the upstream build
// maps them (src/include/compat/wctype.h, which cannot be used here: wasi-libc's <wchar.h>
// declares the isw functions too). Without this, wasi-libc's tables would decide.
#include <ucd/ucd.h>
#define iswalnum ucd_isalnum
#define iswalpha ucd_isalpha
#define iswblank ucd_isblank
#define iswcntrl ucd_iscntrl
#define iswdigit ucd_isdigit
#define iswgraph ucd_isgraph
#define iswlower ucd_islower
#define iswprint ucd_isprint
#define iswpunct ucd_ispunct
#define iswspace ucd_isspace
#define iswupper ucd_isupper
#define iswxdigit ucd_isxdigit
#define tolower ucd_tolower

FILE *aula_fopen(const char *path, const char *mode);
int aula_stat(const char *path, struct stat *st);
DIR *aula_opendir(const char *path);
struct dirent *aula_readdir(DIR *dir);
int aula_closedir(DIR *dir);

#define fopen(path, mode) aula_fopen(path, mode)
#define stat(path, st) aula_stat(path, st)
#define opendir(path) aula_opendir(path)
#define readdir(dir) aula_readdir(dir)
#define closedir(dir) aula_closedir(dir)

#endif
