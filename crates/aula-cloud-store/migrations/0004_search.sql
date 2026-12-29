-- The search of a list: a query of a list has `has_words` in its WHERE, with the texts that a row of the list shows.

-- The text with no accents and no capital letters. The letters are those of `plain` of the web app
-- (`packages/aula-cloud-client/src/search.ts`), so the two find the same rows.
CREATE FUNCTION plain(said TEXT) RETURNS TEXT LANGUAGE sql IMMUTABLE PARALLEL SAFE
RETURN lower(translate(normalize(said, NFC),
  'ÁÀÃÂÄĄĂÅáàãâäąăåÉÈÊËĖĚéèêëęěÍÌÎÏĮİíìîïįıÓÒÔÕÖóòôõöÚÙÛÜŪŲŮŰúùûüūųůűÇČĆçčćĎďĞğŁłÑŃŇñńňŠŚȘŞšśșşŢȚŤţțťÝýŻŹŽżźž',
  'AAAAAAAAaaaaaaaaEEEEEEeeeeeeIIIIIIiiiiiiOOOOOoooooUUUUUUUUuuuuuuuuCCCcccDdGgLlNNNnnnSSSSssssTTTtttYyZZZzzz'));

-- Whether each of `words` is in one of `texts`, in any order. With no words, each row has them. A text can be NULL.
CREATE FUNCTION has_words(words TEXT[], VARIADIC texts TEXT[]) RETURNS BOOLEAN LANGUAGE sql STABLE PARALLEL SAFE
RETURN NOT EXISTS (
  SELECT FROM unnest(words) AS word WHERE strpos(plain(array_to_string(texts, ' ')), plain(word)) = 0
);
