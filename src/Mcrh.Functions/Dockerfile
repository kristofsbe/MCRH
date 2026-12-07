# Build context: repository root.
#   docker build -f src/Mcrh.Functions/Dockerfile -t mcrh-functions .

FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /repo
# Restore first so the package layer is cached until a project file changes.
COPY global.json Directory.Build.props ./
COPY src/Mcrh.Domain/Mcrh.Domain.csproj src/Mcrh.Domain/
COPY src/Mcrh.Functions/Mcrh.Functions.csproj src/Mcrh.Functions/
RUN dotnet restore src/Mcrh.Functions/Mcrh.Functions.csproj
COPY src/Mcrh.Domain/ src/Mcrh.Domain/
COPY src/Mcrh.Functions/ src/Mcrh.Functions/
COPY integration/simulator-fixtures/simulator-fixtures.json integration/simulator-fixtures/
RUN dotnet publish src/Mcrh.Functions/Mcrh.Functions.csproj -c Release --no-restore -o /home/site/wwwroot

FROM mcr.microsoft.com/azure-functions/dotnet-isolated:4-dotnet-isolated10.0
ENV AzureWebJobsScriptRoot=/home/site/wwwroot \
    AzureFunctionsJobHost__Logging__Console__IsEnabled=true \
    FUNCTIONS_WORKER_RUNTIME=dotnet-isolated
COPY --from=build /home/site/wwwroot /home/site/wwwroot
