using BEI.Properties;
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net.Security;
using System.Net.Sockets;
using System.Security.Authentication;
using System.Security.Cryptography.X509Certificates;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

namespace TestLinkClient {
    public static class SocketComm {
        private static readonly RemoteCertificateValidationCallback certValidationCallback = new RemoteCertificateValidationCallback(ValidateServerCertificate);

        public static string Server { get; set; }
        public static string CertificateServerName { get; set; } = "testlink.bench.com";

        static public string SendRequest(StringBuilder request) {
            return SendRequest(request.ToString());
        }
        static public string SendRequest(string request) {
            if (string.IsNullOrEmpty(Server)) {
                throw new Exception("TestLink SocketComm has not been properly initialized.\r\nA value for the Server property is required");
            }
            if (string.IsNullOrEmpty(CertificateServerName)) {
                throw new Exception("TestLink SocketComm has not been properly initialized.\r\nA value for the CertificateServerName is required");
            }

            request = request.Trim();
            
            StringBuilder response = new StringBuilder();
            TcpClient tcpClient = null;
            Stream clientSocketStream = null;
            StreamReader clientSocketStreamReader = null;
            StreamWriter clientSocketStreamWriter = null;
            try {
                // connect to the server
                tcpClient = new TcpClient(Server, 50000);
                clientSocketStream = new SslStream(tcpClient.GetStream(), false, ValidateServerCertificate, null);
                (clientSocketStream as SslStream).AuthenticateAsClient(CertificateServerName, null, SslProtocols.Tls12, false);
                clientSocketStreamReader = new StreamReader(clientSocketStream);
                clientSocketStreamWriter = new StreamWriter(clientSocketStream) { AutoFlush = true };

                // send the request
                clientSocketStreamWriter.Write(request);
                clientSocketStreamWriter.WriteLine();
                clientSocketStreamWriter.WriteLine();

                // read the response
                string line;
                while ((line = clientSocketStreamReader.ReadLine()) != "") {
                    response.AppendLine(line);
                }

                response = new StringBuilder(response.ToString().Trim());
            } finally {
                // disconnect from the server
                if (clientSocketStreamWriter != null) clientSocketStreamWriter.Close();
                if (clientSocketStreamReader != null) clientSocketStreamReader.Close();
                if (clientSocketStream != null) clientSocketStream.Close();
                if (tcpClient != null) tcpClient.Close();
            }
            
            // check for problems
            if (response.Length == 0) {
                throw new Exception("The TestLink server did not return a response");
            }
            if (!response.ToString().StartsWith("OK")) {
                throw new Exception(response.ToString());
            }

            return response.ToString();
        }

        private static bool ValidateServerCertificate(object sender, X509Certificate certificate, X509Chain chain, SslPolicyErrors sslPolicyErrors) {
            return sslPolicyErrors == SslPolicyErrors.None;
        }

    }
}
