export interface Localizer {
  get(key: string): string;
  format(key: string, ...values: readonly (number | string)[]): string;
}

export function createLocalizer(resources: ComponentFramework.Resources): Localizer {
  return {
    get: (key: string): string => resources.getString(key),
    format: (key: string, ...values: readonly (number | string)[]): string =>
      formatResource(resources.getString(key), values),
  };
}

export function formatResource(template: string, values: readonly (number | string)[]): string {
  return values.reduce<string>(
    (result, value, index) => result.split(`%${index + 1}`).join(String(value)),
    template,
  );
}
