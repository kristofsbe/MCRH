# Build context: repository root.
#   docker build -f src/Mcrh.Functions/Dockerfile -t mcrh-functions .

FROM mcr.microsoft.com/dotnet/sdk:8.0 AS build
WORKDIR /repo
COPY global.json Directory.Build.props ./
COPY src/Mcrh.Domain/ src/Mcrh.Domain/
COPY src/Mcrh.Functions/ src/Mcrh.Functions/
COPY integration/simulator-fixtures/simulator-fixtures.json integration/simulator-fixtures/
RUN dotnet publish src/Mcrh.Functions/Mcrh.Functions.csproj -c Release -o /home/site/wwwroot

FROM mcr.microsoft.com/azure-functions/dotnet-isolated:4-dotnet-isolated8.0
ENV AzureWebJobsScriptRoot=/home/site/wwwroot \
    AzureFunctionsJobHost__Logging__Console__IsEnabled=true \
    FUNCTIONS_WORKER_RUNTIME=dotnet-isolated
COPY --from=build /home/site/wwwroot /home/site/wwwroot
