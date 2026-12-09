# ADR 04: `aula web` and `aula site` are the same app

## Decision

`aula web` and `aula site` aim to be equal, ideally by construction. They share one page, one router, one path layout and one asset layout, made by the same code, not by two copies kept in step. A difference between them needs a reason.

## Why

A difference with no reason costs time: a bug shows in one and not in the other, and a test of one does not cover the other.
