from rest_framework import serializers


class ListEntrySerializer(serializers.ModelSerializer):
    """An entry in a list that is always replaced whole.

    DRF drops required fields from nested serializers during a PATCH, but an
    entry without its skill, role, or event means nothing.
    """

    def to_internal_value(self, data):
        value = super().to_internal_value(data)
        missing = [name for name, field in self.fields.items() if field.required and field.source not in value]
        if missing:
            raise serializers.ValidationError({name: ["This field is required."] for name in missing})
        return value
