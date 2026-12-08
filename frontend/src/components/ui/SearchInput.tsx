import { Search, X } from 'lucide-react';
import { forwardRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Input, type InputProps } from './Input';
import { Spinner } from './Spinner';

export interface SearchInputProps extends Omit<
  InputProps,
  'value' | 'onChange' | 'leading' | 'trailing' | 'type'
> {
  value: string;
  onChange: (value: string) => void;
  loading?: boolean;
}

/** Controlled search field with a clear button. Debounce in the caller (`useDebouncedValue`). */
export const SearchInput = forwardRef<HTMLInputElement, SearchInputProps>(function SearchInput(
  { value, onChange, loading, placeholder, ...rest },
  ref,
) {
  const { t } = useTranslation();
  return (
    <Input
      ref={ref}
      type="search"
      role="searchbox"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder ?? t('common:search')}
      autoComplete="off"
      leading={<Search />}
      trailing={
        loading ? (
          <span className="text-faint flex size-8 items-center justify-center">
            <Spinner label={null} />
          </span>
        ) : value ? (
          <button
            type="button"
            onClick={() => onChange('')}
            aria-label={t('common:clear')}
            className="text-faint hover:text-ink flex size-8 items-center justify-center rounded-sm pointer-coarse:size-10"
          >
            <X className="size-4" />
          </button>
        ) : undefined
      }
      className="[&_input::-webkit-search-cancel-button]:hidden"
      {...rest}
    />
  );
});
