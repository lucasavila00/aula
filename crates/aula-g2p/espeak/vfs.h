// Included before every eSpeak NG source file (clang -include): eSpeak NG reads its data files
// from memory (vfs.c), not from a file system, so the component works in a browser too.
#ifndef AULA_VFS_H
#define AULA_VFS_H

#include <dirent.h>
#include <stdio.h>
#include <sys/stat.h>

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
